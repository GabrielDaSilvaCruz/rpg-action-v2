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

type Fit = {
  chest: number; hips: number; arms: number;
  cuff?: boolean;
  tuck?: 'vest' | 'tunic' | 'belt' | 'outerVest';
};
function shape(p: THREE.Vector3, female: boolean, strength: number, base: PhysiqueBase, fit: Fit) {
  const { x, y, z } = p;
  const side = Math.abs(x);
  const smooth = THREE.MathUtils.smoothstep;

  if (female) {
    const f = FEMALE_BODY[base];
    const waist = falloff(y, 1.165, 0.125);
    const hip = falloff(y, 0.945, 0.21);
    const thigh = falloff(y, 0.77, 0.21);
    const seat = falloff(y, 0.93, 0.2) * smooth(-z, 0, 0.14);
    const bust = falloff(y, 1.317, 0.166) * smooth(z, -0.04, 0.082) * falloff(side, 0.063, 0.185);
    // Slender arms (the bind pose extends them along X); fades out before the
    // wrist so hand grips, weapons and bracers stay attached to the same place.
    const arm = smooth(side, 0.14, 0.22) * (1 - smooth(side, 0.46, 0.6)) * falloff(y, 1.41, 0.17);
    p.x += strength * x * (
      0.15 * f.hip * hip + 0.085 * f.thigh * thigh - 0.065 * f.waist * waist + 0.17 * f.bust * bust
    );
    p.z += strength * (
      0.033 * f.bust * bust
      - 0.036 * f.hip * seat * (0.82 + 0.18 * falloff(side, 0.085, 0.1))
      + (z + 0.025) * (0.13 * f.thigh * thigh - 0.06 * f.waist * waist)
    );
    p.y += strength * (0.003 * f.bust * bust + 0.01 * f.hip * seat);
    // Extra volume follows the same anatomical regions on skin and clothes.
    p.x += x * (.064 * fit.chest * bust + .072 * fit.hips * hip + .026 * fit.hips * thigh);
    p.z += .024 * fit.chest * bust - .026 * fit.hips * seat + .044 * fit.hips * thigh * (z + .025);
    p.y += .001 * fit.chest * bust + .005 * fit.hips * seat;
    const slim = 1 - 0.04 * f.arm * strength * arm;
    p.y = 1.405 + (p.y - 1.405) * slim;
    p.z = -0.062 + (p.z + 0.062) * slim;
  } else {
    // Keep the deltoid and chest from both expanding the armhole. The
    // biceps and forearm taper into the elbow and hand independently.
    const trunk = 1 - smooth(side, .125, .26);
    const chest = falloff(y, 1.389, .192) * trunk;
    const shoulder = falloff(side, .248, .135);
    const bicep = falloff(side, .365, .143);
    const forearm = falloff(side, .558, .115);
    const arm = (.145 * shoulder + .19 * bicep + .135 * forearm)
      * smooth(y, 1.26, 1.35) * (strength + .52 * fit.arms);
    const thigh = falloff(y, .804, .269);
    const taper = falloff(y, 1.379, .25) * (1 - smooth(side, .14, .345));
    p.x += x * ((.118 * strength + .047 * fit.chest) * taper
      + strength * (.124 * thigh - .032 * falloff(y, 1.17, .105)));
    p.y += (y - 1.436) * arm;
    p.z += (z + .065) * arm + (z + .019) * .146 * strength * thigh
      + chest * ((.147 * strength + .066 * fit.chest) * (z + .019)
        + (.013 * strength + .008 * fit.chest) * smooth(z, -.015, .08));
  }

  // Arm meshes end on a jagged seam that only mates with the bare torso.
  // Nest it inside the garment, fading to the full arm before the elbow.
  if (fit.tuck === 'vest' || fit.tuck === 'tunic') {
    const sleeve = fit.tuck === 'tunic';
    const t = female ? 1 - smooth(side, .16, .232)
      : 1 - smooth(side, sleeve ? .27 : .239, sleeve ? .405 : .316);
    const radius = 1 - t * (sleeve ? .61 : base === 'human' ? .49 : .30);
    p.x -= Math.sign(x) * t * (female ? .044 : .072);
    p.y = THREE.MathUtils.lerp(female ? 1.398 : 1.427, p.y, radius);
    p.z = THREE.MathUtils.lerp(-.06, p.z, radius);
  } else if (fit.tuck === 'outerVest') {
    // Lay the raised lip over the upper arm instead of pulling it upright.
    const edge = smooth(side, .145, .213) * smooth(y, 1.4, 1.536);
    p.y -= edge * .025;
    p.x += Math.sign(x) * edge * .012;
    // Leave clearance for the trousers under the split back hem.
    const hem = 1 - smooth(y, .97, 1.095);
    p.z -= .013 * hem * smooth(-z, .035, .125);
    p.x *= 1 + .04 * hem;
  } else if (fit.tuck === 'belt') {
    const t = falloff(y, 1.175, .122);
    p.x *= 1 - .081 * t;
    p.z *= 1 - .10 * t;
  }
  // The human elbow sits slightly above the short-sleeve kit's elbow.
  if (fit.cuff) {
    const t = smooth(side, .315, .45);
    p.y += t * (.026 + .12 * (p.y - 1.425));
    p.z += t * (-.007 + .12 * (p.z + .06));
  }
  return p;
}

function buildFit(mesh: THREE.SkinnedMesh, female: boolean, strength: number, base: PhysiqueBase, fit: Fit) {
  const result = mesh.geometry.clone();
  // Anchor the hidden seam to the same clavicle as the vest. Otherwise
  // raising the fishing rod can rotate its open edge through the armhole.
  const clavicle = fit.tuck === 'vest' && !female
    ? ['clavicle_r', 'clavicle_l'].map(name => mesh.skeleton.bones.findIndex(b => b.name === name))
    : null;
  const { position, normal } = result.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    if (p.y < 0.53 || p.y > 1.62) continue;
    if (clavicle && Math.abs(p.x) <= .242) {
      const bone = clavicle[p.x > 0 ? 1 : 0];
      if (bone >= 0) {
        result.attributes.skinIndex.setXYZW(i, bone, 0, 0, 0);
        result.attributes.skinWeight.setXYZW(i, 1, 0, 0, 0);
      }
    }
    // Transform two tangents of the original smooth normal. Re-averaging face
    // normals would create sharp edges at texture seams and sleeve boundaries.
    n.fromBufferAttribute(normal, i);
    if (Math.abs(n.y) < 0.9) u.set(0, 1, 0);
    else u.set(1, 0, 0);
    u.cross(n).normalize();
    v.crossVectors(n, u);
    shape(u.multiplyScalar(0.001).add(p), female, strength, base, fit);
    shape(v.multiplyScalar(0.001).add(p), female, strength, base, fit);
    shape(p, female, strength, base, fit);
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
  base: PhysiqueBase = 'human',
  config: Pick<ModularEquipmentConfig, 'chestFit' | 'hipFit' | 'armFit' | 'torso' | 'arms' | 'belts'> = {},
  underPlate = false
) {
  const strength = physiqueStrength(physique, gender);
  const level = (n?: number) => n === 1 || n === -1 ? n : 0;
  const fit = { chest: level(config.chestFit), hips: gender === 'female' ? level(config.hipFit) : 0,
    arms: gender === 'male' ? level(config.armFit) : 0 };
  const wearingTop = config.torso === 'ranger' || config.torso === 'peasant';
  const shortSleeve = gender === 'male' && config.torso === 'peasant';
  const key = [gender, base, strength, fit.chest, fit.hips, fit.arms, underPlate].join(':');
  root.traverse(node => {
    if (!(node instanceof THREE.SkinnedMesh) || !parts.test(node.name)) return;
    let tuck: Fit['tuck'];
    if (wearingTop && node.name === 'Base_Arms' && config.arms === 'none') {
      tuck = shortSleeve ? 'tunic' : 'vest';
    } else if (gender === 'male' && config.torso === 'ranger' && node.name === 'Part_Body') {
      tuck = 'outerVest';
    } else if (shortSleeve && node.name === 'Part_Arms') {
      tuck = 'tunic';
    } else if (shortSleeve && node.name === 'Part_Body' && config.belts) {
      tuck = 'belt';
    }
    const cuff = gender === 'male' && base === 'human' && node.name === 'Part_Arms' && config.arms === 'peasant';
    if (!cuff && !strength && !fit.chest && !fit.hips && !fit.arms && !tuck) return;
    const variant = [key, tuck, cuff].join(':');
    const source = node.geometry;
    let variants = fitted.get(source);
    if (!variants) fitted.set(source, variants = new Map());
    let geometry = variants.get(variant);
    if (!geometry) {
      const covered = underPlate && node.name === 'Part_Body';
      geometry = buildFit(node, gender === 'female', strength, base,
        { ...fit, tuck, cuff, chest: covered ? Math.min(0, fit.chest) : fit.chest });
      variants.set(variant, geometry);
    }
    node.geometry = geometry;
    node.boundingBox = node.boundingSphere = null;
  });
}
