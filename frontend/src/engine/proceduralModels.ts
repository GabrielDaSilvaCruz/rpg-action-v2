import { buildFirePit, createSpit } from './campfire';
import { applySkylight, shadeProp } from './surfaceFinish';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BaseStyle,
  BuiltinMiniKind,
  FootprintSize,
  MiniFinish,
  PropKind,
  TILE_SIZE,
} from '../types/vtt';
import { createFinishMaterial } from './modelNormalizer';

function createBeveledRectGeo(
  w: number,
  h: number,
  d: number,
  bevel = 0.016,
  radius = 0.02
): THREE.ExtrudeGeometry {
  const hw = Math.max(0.01, w / 2 - bevel);
  const hd = Math.max(0.01, d / 2 - bevel);
  const r = Math.min(radius, hw * 0.45, hd * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r);
  s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r);
  s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const depth = Math.max(0.01, h - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

export function createContactShadow(
  contactShadowMap: THREE.Texture,
  footprint: FootprintSize
): THREE.Mesh {
  const size = footprint * TILE_SIZE * 1.15;
  const geo = new THREE.PlaneGeometry(size, size);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.83,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.isShadow = true;
  mesh.raycast = () => {};
  mesh.position.y = 0.016;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * 5 Sculpted RPG Character Bases inspired by MakerWorld / TaleSpire plinths
 */
export function createMiniBase(
  footprint: FootprintSize,
  rimColorHex: string,
  baseStyle: BaseStyle = 'rune'
): THREE.Group {
  const group = new THREE.Group();
  const radius = footprint * TILE_SIZE * 0.42;
  const height = 0.085;
  const rimColor = new THREE.Color(rimColorHex || '#d97706');

  const points = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius, 0.024),
    new THREE.Vector2(radius * 0.94, 0.045),
    new THREE.Vector2(radius * 0.9, height),
    new THREE.Vector2(0, height),
  ];
  const baseGeo = new THREE.LatheGeometry(points, 32);

  const plinthColor =
    baseStyle === 'royal'
      ? 0x2c191d
      : baseStyle === 'moss'
      ? 0x262119
      : baseStyle === 'magma'
      ? 0x161213
      : 0x1a1e26;

  const baseMat = new THREE.MeshStandardMaterial({
    color: plinthColor,
    roughness: baseStyle === 'royal' ? 0.38 : 0.72,
    metalness: baseStyle === 'royal' ? 0.38 : 0.14,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.castShadow = false;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  const ringGeo = new THREE.TorusGeometry(radius * 0.955, 0.018, 10, 36);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({
    color: baseStyle === 'royal' ? 0xe5b94c : rimColor,
    roughness: 0.22,
    metalness: 0.84,
    emissive: baseStyle === 'magma' ? new THREE.Color(0xea580c) : rimColor,
    emissiveIntensity: baseStyle === 'magma' ? 0.35 : 0.14,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.y = 0.022;
  group.add(ringMesh);

  if (baseStyle === 'rune') {
    const runeGeo = new THREE.RingGeometry(radius * 0.56, radius * 0.67, 6);
    runeGeo.rotateX(-Math.PI / 2);
    const runeMat = new THREE.MeshStandardMaterial({
      color: rimColor,
      emissive: rimColor,
      emissiveIntensity: 0.75,
      roughness: 0.3,
      side: THREE.DoubleSide,
    });
    const rune = new THREE.Mesh(runeGeo, runeMat);
    rune.position.y = height + 0.004;
    group.add(rune);
  } else if (baseStyle === 'cobble') {
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x5d6470,
      roughness: 0.86,
      metalness: 0.06,
    });
    const slabOffsets = [
      [-0.14, -0.1, 0.23, 0.17],
      [0.14, -0.12, 0.21, 0.19],
      [-0.1, 0.15, 0.25, 0.15],
      [0.15, 0.12, 0.17, 0.19],
    ];
    slabOffsets.forEach(([sx, sz, sw, sd], idx) => {
      const slab = new THREE.Mesh(
        createBeveledRectGeo(sw * footprint * 0.9, 0.024, sd * footprint * 0.9, 0.005, 0.015),
        stoneMat
      );
      slab.position.set(sx * footprint, height + 0.008 + (idx % 2) * 0.004, sz * footprint);
      slab.rotation.y = idx * 0.18;
      group.add(slab);
    });
  } else if (baseStyle === 'moss') {
    const turfMat = new THREE.MeshStandardMaterial({ color: 0x355e34, roughness: 0.92 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x676d75, roughness: 0.86 });
    const turf = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.85, radius * 0.87, 0.016, 20), turfMat);
    turf.position.y = height + 0.006;
    const rock1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.065 * footprint, 0), rockMat);
    rock1.position.set(-radius * 0.45, height + 0.025, radius * 0.25);
    const rock2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.045 * footprint, 0), rockMat);
    rock2.position.set(radius * 0.48, height + 0.02, -radius * 0.3);
    group.add(turf, rock1, rock2);
  } else if (baseStyle === 'magma') {
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0xff6b1a,
      emissive: 0xea580c,
      emissiveIntensity: 1.25,
      roughness: 0.4,
    });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.84, radius * 0.86, 0.012, 18), glowMat);
    core.position.y = height + 0.003;
    const crustMat = new THREE.MeshStandardMaterial({ color: 0x1e191a, roughness: 0.9 });
    [
      [-0.14, -0.12],
      [0.14, 0.08],
      [-0.08, 0.16],
    ].forEach(([cx, cz]) => {
      const rock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11 * footprint, 0.13 * footprint, 0.026, 6),
        crustMat
      );
      rock.position.set(cx * footprint, height + 0.01, cz * footprint);
      group.add(rock);
    });
    group.add(core);
  } else if (baseStyle === 'royal') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe5b94c,
      metalness: 0.92,
      roughness: 0.2,
    });
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.8, 0.014, 8, 28), goldMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = height + 0.006;
    group.add(innerRing);
  }

  const notchGeo = new THREE.ConeGeometry(0.055 * Math.sqrt(footprint), 0.08, 4);
  notchGeo.rotateX(Math.PI / 2);
  const notch = new THREE.Mesh(notchGeo, ringMat);
  notch.position.set(0, 0.032, radius * 0.98);
  group.add(notch);

  return group;
}

export function createBuiltinMiniature(
  kind: BuiltinMiniKind,
  finish: MiniFinish,
  colorHex: string,
  footprint: FootprintSize,
  resinBump?: THREE.Texture
): THREE.Group {
  const root = new THREE.Group();
  const baseTopY = 0.085;
  const accentColor = new THREE.Color(colorHex || '#d97706');

  const bodyMat =
    finish === 'original'
      ? createFinishMaterial('bronze', colorHex, resinBump)
      : createFinishMaterial(finish, colorHex, resinBump);

  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x2a2f3a,
    metalness: 0.86,
    roughness: 0.28,
  });
  const brightSteel = new THREE.MeshStandardMaterial({
    color: 0xd4dbe3,
    metalness: 0.92,
    roughness: 0.18,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.08,
    roughness: 0.78,
  });
  const goldTrim = new THREE.MeshStandardMaterial({
    color: 0xe2ab43,
    metalness: 0.92,
    roughness: 0.2,
  });
  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xd9d2c5,
    metalness: 0.05,
    roughness: 0.74,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6b4423,
    metalness: 0.06,
    roughness: 0.78,
  });

  for (const material of [bodyMat, darkMetal, brightSteel, clothMat, goldTrim, boneMat, woodMat]) {
    applySkylight(material);
  }
  const fig = new THREE.Group();
  fig.position.y = baseTopY;

  if (kind === 'paladin') {
    // Sculpted greaves & armored skirt
    const lowerPoints = [
      new THREE.Vector2(0.19, 0),
      new THREE.Vector2(0.17, 0.25),
      new THREE.Vector2(0.135, 0.44),
      new THREE.Vector2(0, 0.44),
    ];
    fig.add(new THREE.Mesh(new THREE.LatheGeometry(lowerPoints, 16), darkMetal));

    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.024, 8, 20), goldTrim);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.45;
    fig.add(belt);

    const torso = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.13, 0),
          new THREE.Vector2(0.175, 0.22),
          new THREE.Vector2(0.16, 0.36),
          new THREE.Vector2(0, 0.38),
        ],
        16
      ),
      bodyMat
    );
    torso.position.y = 0.44;
    fig.add(torso);

    // Layered pauldrons with gold trim
    const pauldronGeo = new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);
    [-1, 1].forEach((side) => {
      const p = new THREE.Mesh(pauldronGeo, brightSteel);
      p.position.set(side * 0.2, 0.77, 0);
      p.rotation.z = -side * 0.35;
      const pRim = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 6, 16), goldTrim);
      pRim.rotation.x = Math.PI / 2;
      pRim.position.set(side * 0.21, 0.75, 0);
      pRim.rotation.y = -side * 0.35;
      fig.add(p, pRim);
    });

    // Visored knight greathelm + swept plume
    const helm = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.105, 0),
          new THREE.Vector2(0.11, 0.14),
          new THREE.Vector2(0.085, 0.21),
          new THREE.Vector2(0, 0.23),
        ],
        16
      ),
      brightSteel
    );
    helm.position.y = 0.81;
    const visor = new THREE.Mesh(createBeveledRectGeo(0.14, 0.03, 0.06, 0.006), goldTrim);
    visor.position.set(0, 0.92, 0.09);
    const plumeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.03, 0.02),
      new THREE.Vector3(0, 1.11, -0.07),
      new THREE.Vector3(0, 1.02, -0.18),
    ]);
    const crest = new THREE.Mesh(new THREE.TubeGeometry(plumeCurve, 10, 0.032, 8, false), clothMat);

    // Curved flowing cape
    const capeShape = new THREE.Shape();
    capeShape.moveTo(-0.14, 0);
    capeShape.lineTo(0.14, 0);
    capeShape.lineTo(0.22, -0.68);
    capeShape.lineTo(-0.22, -0.68);
    capeShape.closePath();
    const cape = new THREE.Mesh(
      new THREE.ExtrudeGeometry(capeShape, {
        depth: 0.028,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2,
      }),
      clothMat
    );
    cape.position.set(0, 0.78, -0.14);
    cape.rotation.x = 0.18;
    fig.add(helm, visor, crest, cape);

    // Beveled heater shield + boss
    const shieldShape = new THREE.Shape();
    shieldShape.moveTo(0, -0.24);
    shieldShape.lineTo(0.15, 0.04);
    shieldShape.lineTo(0.13, 0.22);
    shieldShape.lineTo(-0.13, 0.22);
    shieldShape.lineTo(-0.15, 0.04);
    shieldShape.closePath();
    const shield = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shieldShape, {
        depth: 0.035,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2,
      }),
      goldTrim
    );
    shield.position.set(-0.24, 0.54, 0.11);
    shield.rotation.y = -0.38;

    // Tapered broadsword
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.024, 0);
    bladeShape.lineTo(0.024, 0);
    bladeShape.lineTo(0.018, 0.48);
    bladeShape.lineTo(0, 0.58);
    bladeShape.lineTo(-0.018, 0.48);
    bladeShape.closePath();
    const blade = new THREE.Mesh(
      new THREE.ExtrudeGeometry(bladeShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
      }),
      brightSteel
    );
    blade.position.set(0.24, 0.51, 0.08);
    blade.rotation.x = 0.35;
    const guard = new THREE.Mesh(createBeveledRectGeo(0.16, 0.03, 0.04, 0.006), goldTrim);
    guard.position.set(0.24, 0.5, 0.07);
    guard.rotation.x = 0.35;
    fig.add(shield, blade, guard);
  } else if (kind === 'mage') {
    const robePoints = [
      new THREE.Vector2(0.23, 0),
      new THREE.Vector2(0.19, 0.28),
      new THREE.Vector2(0.13, 0.58),
      new THREE.Vector2(0.16, 0.76),
      new THREE.Vector2(0, 0.78),
    ];
    fig.add(new THREE.Mesh(new THREE.LatheGeometry(robePoints, 20), clothMat));

    const sash = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.026, 8, 22), goldTrim);
    sash.rotation.x = Math.PI / 2;
    sash.position.y = 0.56;
    const mantle = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 16, 1, true), darkMetal);
    mantle.position.y = 0.72;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), bodyMat);
    head.position.y = 0.87;
    const beard = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.16, 8), boneMat);
    beard.rotation.x = Math.PI;
    beard.position.set(0, 0.77, 0.065);
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.24, 0.025, 20), clothMat);
    hatBrim.position.y = 0.94;
    const hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.36, 16), clothMat);
    hatCone.position.set(0, 1.11, -0.02);
    hatCone.rotation.x = -0.16;
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.12, 10), woodMat);
    staff.position.set(0.23, 0.56, 0.08);
    staff.rotation.z = -0.08;
    const cage = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 6, 16), goldTrim);
    cage.position.set(0.28, 1.16, 0.08);
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.072, 1),
      new THREE.MeshPhysicalMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.0,
        roughness: 0.1,
        clearcoat: 1,
      })
    );
    orb.position.set(0.28, 1.16, 0.08);
    const book = new THREE.Mesh(createBeveledRectGeo(0.15, 0.04, 0.19, 0.008), goldTrim);
    book.position.set(-0.19, 0.62, 0.14);
    book.rotation.set(0.4, 0.2, 0.2);
    fig.add(sash, mantle, head, beard, hatBrim, hatCone, staff, cage, orb, book);
  } else if (kind === 'rogue') {
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 6, 10), darkMetal);
    legL.position.set(-0.08, 0.2, 0.04);
    const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 6, 10), darkMetal);
    legR.position.set(0.08, 0.2, -0.04);
    const tunic = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.36, 14), bodyMat);
    tunic.position.y = 0.54;
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.02, 6, 18), woodMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.42;
    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.64, 14, 1, true), clothMat);
    cloak.position.set(0, 0.54, -0.04);
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), clothMat);
    hood.position.set(0, 0.83, -0.01);
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.34, 10), woodMat);
    quiver.position.set(-0.08, 0.68, -0.15);
    quiver.rotation.z = 0.38;
    const daggerL = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.28, 6), brightSteel);
    daggerL.position.set(-0.2, 0.5, 0.14);
    daggerL.rotation.x = Math.PI / 2.4;
    const daggerR = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.28, 6), brightSteel);
    daggerR.position.set(0.2, 0.48, 0.14);
    daggerR.rotation.x = Math.PI / 2.2;
    fig.add(legL, legR, tunic, belt, cloak, hood, quiver, daggerL, daggerR);
  } else if (kind === 'barbarian') {
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.28, 6, 10), darkMetal);
    legL.position.set(-0.1, 0.2, 0);
    const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.28, 6, 10), darkMetal);
    legR.position.set(0.1, 0.2, 0);
    const loin = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.2, 12), clothMat);
    loin.position.y = 0.36;
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.4, 14), bodyMat);
    chest.position.y = 0.64;
    const furMantle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.065, 10, 18), woodMat);
    furMantle.rotation.x = Math.PI / 2;
    furMantle.position.y = 0.82;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 12), bodyMat);
    head.position.y = 0.94;
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.17, 8), boneMat);
    hornL.position.set(-0.1, 1.02, 0);
    hornL.rotation.z = 0.65;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.17, 8), boneMat);
    hornR.position.set(0.1, 1.02, 0);
    hornR.rotation.z = -0.65;
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 1.05, 10), woodMat);
    haft.position.set(0.26, 0.6, 0.12);
    haft.rotation.set(0.25, 0, -0.2);
    const axeShape = new THREE.Shape();
    axeShape.moveTo(-0.15, -0.11);
    axeShape.quadraticCurveTo(-0.04, -0.05, 0.04, -0.05);
    axeShape.lineTo(0.15, -0.11);
    axeShape.quadraticCurveTo(0.18, 0, 0.15, 0.11);
    axeShape.lineTo(0.04, 0.05);
    axeShape.lineTo(-0.04, 0.05);
    axeShape.lineTo(-0.15, 0.11);
    axeShape.quadraticCurveTo(-0.18, 0, -0.15, -0.11);
    const axeHead = new THREE.Mesh(
      new THREE.ExtrudeGeometry(axeShape, {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
      }),
      brightSteel
    );
    axeHead.position.set(0.35, 1.0, 0.23);
    axeHead.rotation.set(0.25, 0, -0.2);
    fig.add(legL, legR, loin, chest, furMantle, head, hornL, hornR, haft, axeHead);
  } else if (kind === 'cleric') {
    const vestment = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 0.66, 16), clothMat);
    vestment.position.y = 0.33;
    const cuirass = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.145, 0.32, 14), goldTrim);
    cuirass.position.y = 0.64;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), bodyMat);
    head.position.y = 0.9;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.016, 8, 24), goldTrim);
    halo.position.set(0, 0.96, -0.06);
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.035, 18), goldTrim);
    shield.rotation.x = Math.PI / 2;
    shield.position.set(-0.22, 0.56, 0.09);
    const maceShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 8), darkMetal);
    maceShaft.position.set(0.23, 0.68, 0.12);
    maceShaft.rotation.x = 0.3;
    const maceHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.075, 0), brightSteel);
    maceHead.position.set(0.23, 0.94, 0.21);
    fig.add(vestment, cuirass, head, halo, shield, maceShaft, maceHead);
  } else if (kind === 'bard') {
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 6, 10), darkMetal);
    legL.position.set(-0.08, 0.2, 0);
    const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.3, 6, 10), darkMetal);
    legR.position.set(0.08, 0.2, 0);
    const doublet = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.38, 12), clothMat);
    doublet.position.y = 0.56;
    const cape = new THREE.Mesh(createBeveledRectGeo(0.24, 0.55, 0.03, 0.008), clothMat);
    cape.position.set(-0.06, 0.52, -0.14);
    cape.rotation.set(0.2, 0.2, 0.15);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 12), bodyMat);
    head.position.y = 0.85;
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.022, 18), darkMetal);
    hatBrim.position.y = 0.92;
    hatBrim.rotation.z = 0.15;
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.22, 6), goldTrim);
    feather.position.set(-0.12, 1.04, -0.02);
    feather.rotation.z = 0.65;
    const luteBody = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), woodMat);
    luteBody.scale.set(1, 1.25, 0.55);
    luteBody.position.set(0.04, 0.55, 0.17);
    luteBody.rotation.z = -0.5;
    const luteNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.28, 8), woodMat);
    luteNeck.position.set(0.16, 0.68, 0.18);
    luteNeck.rotation.z = -0.75;
    fig.add(legL, legR, doublet, cape, head, hatBrim, feather, luteBody, luteNeck);
  } else if (kind === 'ranger') {
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.28, 6, 10), darkMetal);
    legL.position.set(-0.075, 0.2, 0);
    const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.28, 6, 10), darkMetal);
    legR.position.set(0.075, 0.2, 0);
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.44, 14), clothMat);
    coat.position.y = 0.56;
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 12), clothMat);
    hood.position.y = 0.87;
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.36, 10), woodMat);
    quiver.position.set(0.08, 0.72, -0.15);
    quiver.rotation.z = -0.4;
    const bowCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.22, 0.24, 0.18),
      new THREE.Vector3(-0.29, 0.56, 0.27),
      new THREE.Vector3(-0.22, 0.88, 0.18),
    ]);
    const bow = new THREE.Mesh(new THREE.TubeGeometry(bowCurve, 14, 0.022, 8, false), woodMat);
    fig.add(legL, legR, coat, hood, quiver, bow);
  } else if (kind === 'skeleton') {
    const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.03, 0.42, 8), boneMat);
    legL.position.set(-0.07, 0.21, 0);
    const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.03, 0.42, 8), boneMat);
    legR.position.set(0.07, 0.21, 0);
    const pelvis = new THREE.Mesh(createBeveledRectGeo(0.16, 0.07, 0.1, 0.01), boneMat);
    pelvis.position.y = 0.42;
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.38, 8), boneMat);
    spine.position.y = 0.58;
    for (let r = 0; r < 3; r++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.105 - r * 0.01, 0.016, 6, 14), boneMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = 0.72 - r * 0.06;
      fig.add(rib);
    }
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 12), boneMat);
    skull.position.y = 0.88;
    const jaw = new THREE.Mesh(createBeveledRectGeo(0.09, 0.06, 0.09, 0.008), boneMat);
    jaw.position.set(0, 0.81, 0.04);
    const scimitar = new THREE.Mesh(createBeveledRectGeo(0.03, 0.46, 0.016, 0.004), darkMetal);
    scimitar.position.set(0.2, 0.68, 0.14);
    scimitar.rotation.x = 0.4;
    const buckler = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.028, 14), woodMat);
    buckler.rotation.x = Math.PI / 2;
    buckler.position.set(-0.18, 0.58, 0.1);
    fig.add(legL, legR, pelvis, spine, skull, jaw, scimitar, buckler);
  } else if (kind === 'orc') {
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.25, 6, 10), darkMetal);
    legL.position.set(-0.11, 0.19, 0);
    const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.25, 6, 10), darkMetal);
    legR.position.set(0.11, 0.19, 0);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 0.44, 14), bodyMat);
    torso.position.y = 0.56;
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 10), darkMetal);
    shoulder.position.set(-0.25, 0.74, 0);
    const head = new THREE.Mesh(createBeveledRectGeo(0.2, 0.2, 0.2, 0.025), clothMat);
    head.position.set(0, 0.88, 0.04);
    const tuskL = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.08, 6), boneMat);
    tuskL.position.set(-0.055, 0.82, 0.15);
    const tuskR = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.08, 6), boneMat);
    tuskR.position.set(0.055, 0.82, 0.15);
    const hammerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 8), woodMat);
    hammerShaft.position.set(0.28, 0.58, 0.14);
    hammerShaft.rotation.x = 0.25;
    const hammerHead = new THREE.Mesh(createBeveledRectGeo(0.16, 0.16, 0.26, 0.015), darkMetal);
    hammerHead.position.set(0.28, 0.98, 0.24);
    hammerHead.rotation.x = 0.25;
    fig.add(legL, legR, torso, shoulder, head, tuskL, tuskR, hammerShaft, hammerHead);
  } else if (kind === 'beholder') {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), clothMat);
    body.position.y = 0.62;
    const mainEye = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.15 })
    );
    mainEye.position.set(0, 0.68, 0.22);
    const pupil = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0xef4444, emissiveIntensity: 0.85 })
    );
    pupil.position.set(0, 0.68, 0.315);
    for (let t = -3; t <= 3; t++) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.07, 5), boneMat);
      fang.position.set(t * 0.036, 0.49, 0.23 - Math.abs(t) * 0.012);
      fang.rotation.x = Math.PI;
      fig.add(fang);
    }
    fig.add(body, mainEye, pupil);

    const eyeGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = Math.cos(a) * 0.22;
      const sz = Math.sin(a) * 0.22;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.7, 0.78, sz * 0.7),
        new THREE.Vector3(sx * 1.4, 0.96 + (i % 2) * 0.1, sz * 1.4),
        new THREE.Vector3(sx * 1.65, 1.08 + (i % 3) * 0.06, sz * 1.65),
      ]);
      const stalk = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.025, 8, false), bodyMat);
      const smallEye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), eyeGlowMat);
      smallEye.position.set(sx * 1.65, 1.08 + (i % 3) * 0.06, sz * 1.65);
      fig.add(stalk, smallEye);
    }
  } else if (kind === 'mimic') {
    const baseBox = new THREE.Mesh(createBeveledRectGeo(0.54, 0.24, 0.38, 0.015), woodMat);
    baseBox.position.y = 0.14;
    const lid = new THREE.Mesh(createBeveledRectGeo(0.54, 0.16, 0.38, 0.015), woodMat);
    lid.position.set(0, 0.38, -0.12);
    lid.rotation.x = -0.65;
    const band = new THREE.Mesh(createBeveledRectGeo(0.57, 0.06, 0.4, 0.008), goldTrim);
    band.position.y = 0.22;
    const tongueCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.24, 0.05),
      new THREE.Vector3(0.04, 0.32, 0.24),
      new THREE.Vector3(-0.04, 0.16, 0.36),
    ]);
    const tongue = new THREE.Mesh(
      new THREE.TubeGeometry(tongueCurve, 12, 0.045, 8, false),
      new THREE.MeshStandardMaterial({ color: 0xa855f7, roughness: 0.3 })
    );
    fig.add(baseBox, lid, band, tongue);
    for (let t = -2; t <= 2; t++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 5), boneMat);
      tooth.position.set(t * 0.1, 0.29, 0.18);
      fig.add(tooth);
    }
  } else if (kind === 'goblin') {
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.22, 10), darkMetal);
    legs.position.y = 0.11;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.26, 10), bodyMat);
    torso.position.set(0, 0.33, 0.03);
    torso.rotation.x = 0.22;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), clothMat);
    head.position.set(0, 0.53, 0.07);
    const earGeo = new THREE.ConeGeometry(0.04, 0.16, 5);
    const earL = new THREE.Mesh(earGeo, clothMat);
    earL.position.set(-0.14, 0.55, 0.04);
    earL.rotation.z = 1.25;
    const earR = new THREE.Mesh(earGeo, clothMat);
    earR.position.set(0.14, 0.55, 0.04);
    earR.rotation.z = -1.25;
    const cleaver = new THREE.Mesh(createBeveledRectGeo(0.03, 0.32, 0.09, 0.005), brightSteel);
    cleaver.position.set(0.2, 0.44, 0.14);
    cleaver.rotation.x = 0.5;
    const buckler = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 14), goldTrim);
    buckler.rotation.z = Math.PI / 2;
    buckler.position.set(-0.18, 0.36, 0.1);
    fig.add(legs, torso, head, earL, earR, cleaver, buckler);
  } else if (kind === 'golem') {
    const legL = new THREE.Mesh(createBeveledRectGeo(0.18, 0.38, 0.2, 0.018), bodyMat);
    legL.position.set(-0.15, 0.19, 0);
    const legR = new THREE.Mesh(createBeveledRectGeo(0.18, 0.38, 0.2, 0.018), bodyMat);
    legR.position.set(0.15, 0.19, 0);
    const torso = new THREE.Mesh(createBeveledRectGeo(0.52, 0.46, 0.34, 0.025), bodyMat);
    torso.position.y = 0.6;
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 1.5,
      })
    );
    core.position.set(0, 0.62, 0.16);
    const head = new THREE.Mesh(createBeveledRectGeo(0.22, 0.18, 0.22, 0.018), darkMetal);
    head.position.y = 0.92;
    const armL = new THREE.Mesh(createBeveledRectGeo(0.18, 0.54, 0.18, 0.018), bodyMat);
    armL.position.set(-0.37, 0.52, 0.04);
    const armR = new THREE.Mesh(createBeveledRectGeo(0.18, 0.54, 0.18, 0.018), bodyMat);
    armR.position.set(0.37, 0.52, 0.04);
    fig.add(legL, legR, torso, core, head, armL, armR);
  } else {
    // Dragon with sculpted snout, jaw, dorsal spine & veined beveled bat wings
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), bodyMat);
    body.scale.set(0.95, 0.85, 1.38);
    body.position.set(0, 0.36, -0.05);
    const neckCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.44, 0.18),
      new THREE.Vector3(0, 0.72, 0.28),
      new THREE.Vector3(0, 0.92, 0.18),
      new THREE.Vector3(0, 1.02, 0.32),
    ]);
    const neck = new THREE.Mesh(new THREE.TubeGeometry(neckCurve, 14, 0.105, 10, false), bodyMat);
    const cranium = new THREE.Mesh(createBeveledRectGeo(0.2, 0.15, 0.22, 0.025), bodyMat);
    cranium.position.set(0, 1.05, 0.36);
    const snout = new THREE.Mesh(createBeveledRectGeo(0.13, 0.1, 0.2, 0.018), bodyMat);
    snout.position.set(0, 1.01, 0.52);
    const jaw = new THREE.Mesh(createBeveledRectGeo(0.11, 0.05, 0.17, 0.01), darkMetal);
    jaw.position.set(0, 0.94, 0.49);
    jaw.rotation.x = 0.18;
    const hornGeo = new THREE.ConeGeometry(0.036, 0.25, 8);
    const hornL = new THREE.Mesh(hornGeo, goldTrim);
    hornL.position.set(-0.08, 1.18, 0.26);
    hornL.rotation.x = -0.68;
    const hornR = new THREE.Mesh(hornGeo, goldTrim);
    hornR.position.set(0.08, 1.18, 0.26);
    hornR.rotation.x = -0.68;
    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.28, -0.35),
      new THREE.Vector3(-0.16, 0.22, -0.58),
      new THREE.Vector3(0.08, 0.32, -0.78),
    ]);
    const tail = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 14, 0.058, 8, false), bodyMat);
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(0.65, 0.48);
    wingShape.lineTo(0.48, -0.06);
    wingShape.lineTo(0.32, 0.08);
    wingShape.lineTo(0.18, -0.08);
    wingShape.lineTo(0, -0.14);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.02,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
    });
    const wingL = new THREE.Mesh(wingGeo, clothMat);
    wingL.position.set(-0.15, 0.56, -0.05);
    wingL.rotation.set(0.15, -Math.PI * 0.82, 0.2);
    const wingR = new THREE.Mesh(wingGeo, clothMat);
    wingR.position.set(0.15, 0.56, -0.05);
    wingR.rotation.set(0.15, -0.18, 0.2);
    fig.add(body, neck, cranium, snout, jaw, hornL, hornR, tail, wingL, wingR);
  }

  const scaleFactor = footprint * 0.92;
  fig.scale.setScalar(scaleFactor);
  fig.position.y = baseTopY;

  fig.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = false;
      child.receiveShadow = true;
      child.frustumCulled = false;
    }
  });

  root.add(fig);
  return root;
}

const sharedStylizedFlameTime = { value: 0 };

/** Atualiza o relógio global de todas as chamas 3D estilizadas (O(1) por quadro). */
export function updateStylizedFlameTime(elapsedSeconds: number): void {
  sharedStylizedFlameTime.value = elapsedSeconds;
}

let cachedFlameTeardropGeo: THREE.LatheGeometry | null = null;
function getFlameTeardropGeo(): THREE.LatheGeometry {
  if (cachedFlameTeardropGeo) return cachedFlameTeardropGeo;
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.62, 0.05),
    new THREE.Vector2(0.95, 0.16),
    new THREE.Vector2(1.0, 0.28),
    new THREE.Vector2(0.86, 0.45),
    new THREE.Vector2(0.60, 0.64),
    new THREE.Vector2(0.32, 0.82),
    new THREE.Vector2(0.10, 0.94),
    new THREE.Vector2(0.0, 1.0),
  ];
  cachedFlameTeardropGeo = new THREE.LatheGeometry(pts, 14);
  return cachedFlameTeardropGeo;
}

function createStylizedFlameMaterial(opts: {
  phase: number;
  speed: number;
  isCore?: boolean;
  swayScale?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedStylizedFlameTime,
      uPhase: { value: opts.phase },
      uSpeed: { value: opts.speed },
      uIsCore: { value: opts.isCore ? 1.0 : 0.0 },
      uSwayScale: { value: opts.swayScale ?? 1.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    blending: opts.isCore ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      uniform float uTime;
      uniform float uPhase;
      uniform float uSpeed;
      uniform float uSwayScale;
      varying float vH;
      varying float vAngle;
      varying float vTime;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        vec3 p = position;
        float h = clamp(p.y, 0.0, 1.0);
        vH = h;
        vAngle = atan(p.z, p.x);

        float t = uTime * uSpeed + uPhase;
        #ifdef USE_INSTANCING
          float id = float(gl_InstanceID);
          t += uTime * mod(id, 3.0) * 0.25 + (id + 1.0) * 1.9;
        #endif
        vTime = t;
        float swayPow = pow(h, 1.35) * uSwayScale;
        float swayX = (sin(t * 2.1 + h * 5.6) * 0.19 + sin(t * 3.9 - h * 9.0 + 1.3) * 0.08) * swayPow;
        float swayZ = (cos(t * 1.8 + h * 4.9 + 0.7) * 0.17 + cos(t * 3.3 - h * 7.8) * 0.07) * swayPow;
        float breathe = 1.0 + sin(t * 4.6 - h * 4.2) * 0.09 * (1.0 - h * 0.4);
        float stretch = 1.0 + sin(t * 3.4 + uPhase * 0.7) * 0.08 * h;

        p.x = p.x * breathe + swayX;
        p.z = p.z * breathe + swayZ;
        p.y = p.y * stretch;

        vec4 local = vec4(p, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          local = instanceMatrix * local;
          mat3 basis = mat3(instanceMatrix);
          n = basis * (n / vec3(dot(basis[0], basis[0]), dot(basis[1], basis[1]), dot(basis[2], basis[2])));
        #endif
        vec4 mvPos = modelViewMatrix * local;
        vNormalView = normalize(normalMatrix * n);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPhase;
      uniform float uSpeed;
      uniform float uIsCore;
      varying float vH;
      varying float vAngle;
      varying float vTime;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float t = vTime;
        // Turbulência orgânica subindo pela chama (recorta línguas vivas de fogo!)
        float w1 = sin(vAngle * 3.0 + vH * 8.5 - t * 4.6);
        float w2 = sin(vAngle * 5.0 - vH * 12.0 - t * 6.2 + 1.7);
        float w3 = cos(vAngle * 2.0 + vH * 6.0 - t * 3.5 + 0.9);
        float turb = (w1 * 0.5 + w2 * 0.3 + w3 * 0.2) * 0.5 + 0.5;

        float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.4);

        // Recorte estilizado das pontas lambendo para cima
        float tipMask = 1.0 - smoothstep(0.58 + turb * 0.34, 0.96, vH);
        float baseMask = smoothstep(0.0, 0.08, vH);

        // Paleta quente vibrante estilo Zelda / RPG (amarelo vivo -> laranja fogo -> vermelho carmesim)
        vec3 colYellow = vec3(1.00, 0.93, 0.24);
        vec3 colGold   = vec3(1.00, 0.68, 0.06);
        vec3 colOrange = vec3(1.00, 0.33, 0.02);
        vec3 colRed    = vec3(0.84, 0.06, 0.01);
        vec3 colDeepR  = vec3(0.55, 0.02, 0.00);

        float heat = clamp(1.0 - vH * 0.92 + (turb - 0.5) * 0.28 - fresnel * 0.38, 0.0, 1.0);
        vec3 col;
        if (uIsCore > 0.5) {
          col = mix(colGold, colYellow, smoothstep(0.18, 0.78, heat));
          float coreAlpha = tipMask * baseMask * (0.55 + 0.35 * ndv);
          if (coreAlpha < 0.03) discard;
          gl_FragColor = vec4(col, coreAlpha);
          return;
        } else {
          col = mix(colDeepR, colRed, smoothstep(0.00, 0.22, heat));
          col = mix(col, colOrange, smoothstep(0.20, 0.52, heat));
          col = mix(col, colGold, smoothstep(0.50, 0.78, heat));
          col = mix(col, colYellow, smoothstep(0.76, 0.96, heat));
        }

        float alpha = tipMask * baseMask * (0.88 - fresnel * 0.18);
        if (alpha < 0.04) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createRisingSparksMesh(count: number, radius: number, riseHeight: number, seed: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = ((i * 2.39996 + seed) % (Math.PI * 2));
    const r = radius * (0.25 + ((i * 37) % 100) / 130);
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = 0.08;
    positions[i * 3 + 2] = Math.sin(a) * r;
    seeds[i * 3] = (i / count) + seed * 0.13;
    seeds[i * 3 + 1] = 0.7 + ((i * 19) % 10) * 0.06;
    seeds[i * 3 + 2] = a;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedStylizedFlameTime,
      uRise: { value: riseHeight },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uRise;
      varying float vLife;
      void main() {
        float life = fract(uTime * 0.52 * aSeed.y + aSeed.x);
        vLife = life;
        vec3 p = position;
        float swirl = uTime * 2.4 + aSeed.z + life * 4.5;
        p.x += sin(swirl) * (0.04 + life * 0.10);
        p.z += cos(swirl * 0.9) * (0.04 + life * 0.10);
        p.y += life * uRise;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((1.0 - life * 0.7) * (44.0 / max(1.0, -mv.z)), 2.5, 9.0);
      }
    `,
    fragmentShader: `
      varying float vLife;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float dist = length(d);
        if (dist > 0.5) discard;
        float glow = smoothstep(0.5, 0.05, dist);
        vec3 col = mix(vec3(1.0, 0.90, 0.25), vec3(0.95, 0.18, 0.02), vLife);
        float alpha = glow * smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.65, 1.0, vLife));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 7;
  return pts;
}

/**
 * Monta um conjunto 3D estilizado de chamas (núcleo amarelo vivo, corpo laranja intenso,
 * pontas vermelho carmesim dançando em GLSL + faíscas subindo).
 */
function createStylizedFlameGroup(opts: {
  radius: number;
  height: number;
  tongues: number;
  spread?: boolean;
  sparks: number;
  seed: number;
}): THREE.Group {
  const flameGroup = new THREE.Group();
  const geo = getFlameTeardropGeo();

  // 1) Chama central alta (vermelho/laranja/amarelo)
  const mainMat = createStylizedFlameMaterial({
    phase: opts.seed,
    speed: 1.55,
    isCore: false,
    swayScale: 1.0,
  });
  const mainMesh = new THREE.Mesh(geo, mainMat);
  mainMesh.scale.set(opts.radius, opts.height, opts.radius);
  mainMesh.renderOrder = 6;
  flameGroup.add(mainMesh);

  // 2) Núcleo interno amarelo dourado brilhante
  const coreMat = createStylizedFlameMaterial({
    phase: opts.seed + 2.3,
    speed: 2.05,
    isCore: true,
    swayScale: 0.72,
  });
  const coreMesh = new THREE.Mesh(geo, coreMat);
  coreMesh.scale.set(opts.radius * 0.56, opts.height * 0.62, opts.radius * 0.56);
  coreMesh.position.y = opts.height * 0.04;
  coreMesh.renderOrder = 7;
  flameGroup.add(coreMesh);

  // 3) Línguas secundárias laterais em torno da base (volume 3D real em todos os ângulos!)
  const tongues = new THREE.InstancedMesh(geo, createStylizedFlameMaterial({
    phase: opts.seed, speed: 1.7, swayScale: 1.18,
  }), opts.tongues);
  tongues.renderOrder = 6;
  const subMesh = new THREE.Object3D();
  for (let i = 0; i < opts.tongues; i++) {
    const angle = (i / opts.tongues) * Math.PI * 2 + opts.seed * 0.4;
    const dist = opts.radius * (opts.spread ? .92 : .48);
    const subH = opts.height * (opts.spread ? .54 + ((i * 17) % 53) / 100 : 0.62 + ((i * 29) % 30) / 100);
    const subR = opts.radius * ((opts.spread ? .39 : .58) + ((i * 17) % 18) / 100);
    subMesh.scale.set(subR, subH, subR);
    subMesh.position.set(Math.cos(angle) * dist, 0.0, Math.sin(angle) * dist);
    subMesh.rotation.z = -Math.cos(angle) * 0.16;
    subMesh.rotation.x = Math.sin(angle) * 0.16;
    subMesh.updateMatrix();
    tongues.setMatrixAt(i, subMesh.matrix);
  }
  flameGroup.add(tongues);

  // 4) Faíscas/brasas luminosas subindo
  if (opts.sparks > 0) {
    flameGroup.add(
      createRisingSparksMesh(opts.sparks, opts.radius * 0.9, opts.height * 1.85, opts.seed)
    );
  }

  return flameGroup;
}

interface SharedPropPalette {
  stoneMat: THREE.MeshStandardMaterial;
  darkStone: THREE.MeshStandardMaterial;
  darkIron: THREE.MeshStandardMaterial;
  woodMat: THREE.MeshStandardMaterial;
  brassMat: THREE.MeshStandardMaterial;
}

const sharedPropPaletteCache = new Map<string, SharedPropPalette>();

function getSharedPropPalette(textures: {
  stoneMap: THREE.Texture;
  woodMap: THREE.Texture;
}): SharedPropPalette {
  const key = `${textures.stoneMap.uuid}:${textures.woodMap.uuid}`;
  const cached = sharedPropPaletteCache.get(key);
  if (cached) return cached;

  if (sharedPropPaletteCache.size >= 4) {
    const oldestKey = sharedPropPaletteCache.keys().next().value;
    if (oldestKey) {
      const old = sharedPropPaletteCache.get(oldestKey);
      if (old) {
        old.stoneMat.dispose();
        old.darkStone.dispose();
        old.darkIron.dispose();
        old.woodMat.dispose();
        old.brassMat.dispose();
      }
      sharedPropPaletteCache.delete(oldestKey);
    }
  }

  const tag = <T extends THREE.Material>(mat: T): T => {
    mat.userData.__sharedMaterial = true;
    return mat;
  };
  const palette: SharedPropPalette = {
    stoneMat: tag(
      new THREE.MeshStandardMaterial({
        map: textures.stoneMap,
        color: 0xd1d2e0,
        roughness: 0.82,
        metalness: 0.08,
      })
    ),
    darkStone: tag(
      new THREE.MeshStandardMaterial({
        color: 0x454b56,
        roughness: 0.88,
        metalness: 0.06,
      })
    ),
    darkIron: tag(
      new THREE.MeshStandardMaterial({
        color: 0x494857,
        roughness: 0.41,
        metalness: 0.64,
      })
    ),
    woodMat: tag(
      new THREE.MeshStandardMaterial({
        map: textures.woodMap,
        color: 0xf0d3c2,
        roughness: 0.76,
        metalness: 0.05,
      })
    ),
    brassMat: tag(
      new THREE.MeshStandardMaterial({
        color: 0xdca43e,
        roughness: 0.22,
        metalness: 0.92,
      })
    ),
  };
  sharedPropPaletteCache.set(key, palette);
  return palette;
}

// Só agrupa peças opacas do mesmo objeto. A unidade de seleção, rotação,
// remoção e colisão continua sendo o objeto colocado pelo mestre.
function mergePropParts(group: THREE.Group) {
  const batches = new Map<THREE.Material, THREE.Mesh[]>();
  for (const part of group.children) {
    if (!(part instanceof THREE.Mesh) || part.children.length || part instanceof THREE.InstancedMesh ||
        !(part.material instanceof THREE.MeshStandardMaterial) || part.material.transparent) continue;
    const batch = batches.get(part.material) ?? [];
    batch.push(part);
    batches.set(part.material, batch);
  }
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue;
    const geometries = parts.map(part => {
      part.updateMatrix();
      const geo = part.geometry.clone().applyMatrix4(part.matrix);
      if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
      return geo;
    });
    const merged = mergeGeometries(geometries, false);
    if (!merged) continue;
    group.remove(...parts);
    group.add(new THREE.Mesh(merged, material));
  }
}

export function disposeTerrainProp(group: THREE.Object3D) {
  group.traverse(part => {
    if (!(part instanceof THREE.Mesh || part instanceof THREE.Points || part instanceof THREE.Line)) return;
    if (part instanceof THREE.InstancedMesh) part.dispose();
    if (part.geometry !== cachedFlameTeardropGeo) part.geometry.dispose();
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    for (const mat of materials) if (!mat.userData.__sharedMaterial) mat.dispose();
  });
}

export function createTerrainProp(
  kind: PropKind | 'campfire',
  textures: { stoneMap: THREE.Texture; woodMap: THREE.Texture }
): { group: THREE.Group; pointLight?: THREE.PointLight; flameMesh?: THREE.Object3D; spit?: ReturnType<typeof createSpit> } {
  const group = new THREE.Group();
  let pointLight: THREE.PointLight | undefined;
  let flameMesh: THREE.Object3D | undefined;

  const { stoneMat, darkStone, darkIron, woodMat, brassMat } = getSharedPropPalette(textures);

  if (kind === 'wall' || kind === 'wall_torch') {
    const plinth = new THREE.Mesh(createBeveledRectGeo(0.98, 0.16, 0.44, 0.015), darkStone);
    plinth.position.y = 0.08;
    // Stacked ashlar stone courses for realistic masonry relief
    for (let row = 0; row < 3; row++) {
      const y = 0.28 + row * 0.26;
      const split = row % 2 === 0;
      if (split) {
        const b1 = new THREE.Mesh(createBeveledRectGeo(0.46, 0.24, 0.34, 0.012), stoneMat);
        b1.position.set(-0.24, y, 0);
        const b2 = new THREE.Mesh(createBeveledRectGeo(0.46, 0.24, 0.34, 0.012), stoneMat);
        b2.position.set(0.24, y, 0);
        group.add(b1, b2);
      } else {
        const bMid = new THREE.Mesh(createBeveledRectGeo(0.54, 0.24, 0.35, 0.012), stoneMat);
        bMid.position.set(0, y, 0);
        const bL = new THREE.Mesh(createBeveledRectGeo(0.2, 0.24, 0.33, 0.01), darkStone);
        bL.position.set(-0.38, y, 0);
        const bR = new THREE.Mesh(createBeveledRectGeo(0.2, 0.24, 0.33, 0.01), darkStone);
        bR.position.set(0.38, y, 0);
        group.add(bMid, bL, bR);
      }
    }
    const cornice = new THREE.Mesh(createBeveledRectGeo(0.99, 0.13, 0.43, 0.015), darkIron);
    cornice.position.y = 1.02;
    const merlonL = new THREE.Mesh(createBeveledRectGeo(0.34, 0.16, 0.38, 0.012), stoneMat);
    merlonL.position.set(-0.28, 1.15, 0);
    const merlonR = new THREE.Mesh(createBeveledRectGeo(0.34, 0.16, 0.38, 0.012), stoneMat);
    merlonR.position.set(0.28, 1.15, 0);
    group.add(plinth, cornice, merlonL, merlonR);

    if (kind === 'wall_torch') {
      const sconceRing = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 8, 14), darkIron);
      sconceRing.position.set(0, 0.78, 0.21);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.28, 8), woodMat);
      stick.position.set(0, 0.85, 0.29);
      stick.rotation.x = 0.35;
      flameMesh = createStylizedFlameGroup({
        radius: 0.07,
        height: 0.26,
        tongues: 2,
        sparks: 3,
        seed: 1.1,
      });
      flameMesh.position.set(0, 0.95, 0.34);
      pointLight = new THREE.PointLight(0xff7b1f, 2.9, 5.4, 1.8);
      pointLight.position.set(0, 1.08, 0.42);
      group.add(sconceRing, stick, flameMesh, pointLight);
    }
  } else if (kind === 'pillar') {
    const plinth = new THREE.Mesh(createBeveledRectGeo(0.58, 0.14, 0.58, 0.018), darkStone);
    plinth.position.y = 0.07;
    const shaftPoints = [
      new THREE.Vector2(0.26, 0),
      new THREE.Vector2(0.24, 0.08),
      new THREE.Vector2(0.19, 0.16),
      new THREE.Vector2(0.18, 0.96),
      new THREE.Vector2(0.24, 1.06),
      new THREE.Vector2(0.27, 1.15),
      new THREE.Vector2(0, 1.15),
    ];
    const shaft = new THREE.Mesh(new THREE.LatheGeometry(shaftPoints, 14), stoneMat);
    shaft.position.y = 0.14;
    const collarB = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 16), darkIron);
    collarB.rotation.x = Math.PI / 2;
    collarB.position.y = 0.22;
    const collarT = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.025, 8, 16), brassMat);
    collarT.rotation.x = Math.PI / 2;
    collarT.position.y = 1.2;
    const capital = new THREE.Mesh(createBeveledRectGeo(0.56, 0.12, 0.56, 0.016), stoneMat);
    capital.position.y = 1.35;
    group.add(plinth, shaft, collarB, collarT, capital);
  } else if (kind === 'campfire') {
    buildFirePit(group, textures.stoneMap, textures.woodMap);
    flameMesh = createStylizedFlameGroup({ radius: .214, height: .51, spread: true, tongues: 9, sparks: 17, seed: 1.9 });
    flameMesh.position.y = .15;
    pointLight = new THREE.PointLight(0xff892c, 2.9, 8.5, 1.6);
    pointLight.position.set(0, .42, .07);
    group.add(flameMesh, pointLight);
  } else if (kind === 'brazier') {
    const baseFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.08, 6), darkIron);
    baseFoot.position.y = 0.04;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.18, 0.34, 8), darkIron);
    stand.position.y = 0.22;
    const bowlPoints = [
      new THREE.Vector2(0.08, 0),
      new THREE.Vector2(0.27, 0.06),
      new THREE.Vector2(0.32, 0.19),
      new THREE.Vector2(0.24, 0.19),
      new THREE.Vector2(0.16, 0.06),
      new THREE.Vector2(0, 0.04),
    ];
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPoints, 16), darkIron);
    bowl.position.y = 0.38;
    const bowlRim = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.02, 8, 16), brassMat);
    bowlRim.rotation.x = Math.PI / 2;
    bowlRim.position.y = 0.56;
    // Riveted bronze feet and a crown of forged leaves. The rings and fins
    // merge with the existing opaque brass and iron batches below.
    for (const [radius, y] of [[.19,.077],[.116,.31],[.267,.445]]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius+.008, .027, 12), brassMat);
      band.position.y = y;
      group.add(band);
    }
    for (let i = 0; i < 8; i++) {
      const angle = Math.PI*i/4;
      const dx = Math.sin(angle), dz = Math.cos(angle);
      const leaf = new THREE.Mesh(new THREE.OctahedronGeometry(.066), darkIron);
      leaf.scale.set(.76, 1.75, .43);
      leaf.rotation.set(.29,angle,0,'YXZ');
      leaf.position.set(dx*.305,.544,dz*.305);
      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(.023), brassMat);
      stud.position.set(dx*.334,.546,dz*.334);
      group.add(leaf,stud);
    }
    const coals = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.20, 1),
      new THREE.MeshStandardMaterial({
        color: 0x3b0c02,
        emissive: 0xff3b00,
        emissiveIntensity: 1.25,
        roughness: 0.88,
      })
    );
    coals.scale.set(1.05, 0.36, 1.05);
    coals.position.y = 0.50;
    flameMesh = createStylizedFlameGroup({
      radius: 0.14,
      height: 0.46,
      tongues: 4,
      sparks: 7,
      seed: 2.7,
    });
    flameMesh.position.y = 0.51;
    pointLight = new THREE.PointLight(0xff7a1a, 3.2, 6.2, 1.7);
    pointLight.position.set(0, 0.88, 0);
    group.add(baseFoot, stand, bowl, bowlRim, coals, flameMesh, pointLight);
  } else if (kind === 'chest') {
    const body = new THREE.Mesh(createBeveledRectGeo(0.58, 0.26, 0.4, 0.015), woodMat);
    body.position.y = 0.13;
    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.195, 0.195, 0.56, 14, 1, false, 0, Math.PI),
      woodMat
    );
    lid.rotation.z = Math.PI / 2;
    lid.position.y = 0.25;
    const bandL = new THREE.Mesh(createBeveledRectGeo(0.055, 0.3, 0.43, 0.008), brassMat);
    bandL.position.set(-0.18, 0.16, 0);
    const bandR = new THREE.Mesh(createBeveledRectGeo(0.055, 0.3, 0.43, 0.008), brassMat);
    bandR.position.set(0.18, 0.16, 0);
    const lock = new THREE.Mesh(createBeveledRectGeo(0.09, 0.11, 0.045, 0.008), brassMat);
    lock.position.set(0, 0.22, 0.21);
    group.add(body, lid, bandL, bandR, lock);
  } else if (kind === 'tree') {
    // Organic gnarled trunk with flared roots + layered foliage clusters
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3321, roughness: 0.92 });
    const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x264b2b, roughness: 0.84 });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x366538, roughness: 0.78 });
    const trunk = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.16, 0),
          new THREE.Vector2(0.11, 0.14),
          new THREE.Vector2(0.08, 0.45),
          new THREE.Vector2(0.04, 0.95),
          new THREE.Vector2(0, 0.95),
        ],
        10
      ),
      trunkMat
    );
    group.add(trunk);
    const clusters = [
      { x: 0, y: 0.68, z: 0, r: 0.36, m: leafMat1 },
      { x: -0.18, y: 0.76, z: 0.14, r: 0.24, m: leafMat2 },
      { x: 0.18, y: 0.78, z: -0.12, r: 0.24, m: leafMat1 },
      { x: 0, y: 0.98, z: 0, r: 0.3, m: leafMat2 },
      { x: 0.1, y: 1.04, z: 0.12, r: 0.2, m: leafMat1 },
      { x: 0, y: 1.24, z: 0, r: 0.21, m: leafMat2 },
    ];
    clusters.forEach((c) => {
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(c.r, 1), c.m);
      puff.scale.set(1.12, 0.82, 1.12);
      puff.position.set(c.x, c.y, c.z);
      group.add(puff);
    });
  } else if (kind === 'stairs') {
    for (let s = 0; s < 4; s++) {
      const h = (s + 1) * 0.115;
      const step = new THREE.Mesh(createBeveledRectGeo(0.9, h, 0.24, 0.012), stoneMat);
      step.position.set(0, h / 2, -0.36 + s * 0.24);
      group.add(step);
    }
    const trimL = new THREE.Mesh(createBeveledRectGeo(0.07, 0.48, 0.96, 0.012), darkStone);
    trimL.position.set(-0.46, 0.24, 0);
    const trimR = new THREE.Mesh(createBeveledRectGeo(0.07, 0.48, 0.96, 0.012), darkStone);
    trimR.position.set(0.46, 0.24, 0);
    group.add(trimL, trimR);
  } else if (kind === 'arch') {
    // True curved stone archway + recessed oak double door
    const archShape = new THREE.Shape();
    archShape.moveTo(-0.49, 0);
    archShape.lineTo(-0.27, 0);
    archShape.lineTo(-0.27, 0.72);
    archShape.absarc(0, 0.72, 0.27, Math.PI, 0, true);
    archShape.lineTo(0.27, 0);
    archShape.lineTo(0.49, 0);
    archShape.lineTo(0.49, 1.22);
    archShape.lineTo(-0.49, 1.22);
    archShape.closePath();

    const archMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(archShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.015,
        bevelSegments: 2,
      }),
      stoneMat
    );
    archMesh.position.set(0, 0, -0.17);
    const keystone = new THREE.Mesh(createBeveledRectGeo(0.18, 0.22, 0.4, 0.012), brassMat);
    keystone.position.set(0, 1.08, 0);
    const doorLeaf = new THREE.Mesh(createBeveledRectGeo(0.38, 0.94, 0.06, 0.01), woodMat);
    doorLeaf.position.set(-0.18, 0.47, 0.14);
    doorLeaf.rotation.y = 0.58;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12), brassMat);
    handle.position.set(-0.04, 0.45, 0.24);
    group.add(archMesh, keystone, doorLeaf, handle);
  } else if (kind === 'table') {
    const top = new THREE.Mesh(createBeveledRectGeo(0.88, 0.075, 0.64, 0.014), woodMat);
    top.position.y = 0.42;
    const legGeo = new THREE.CylinderGeometry(0.036, 0.045, 0.4, 8);
    [
      [-0.34, -0.22],
      [0.34, -0.22],
      [-0.34, 0.22],
      [0.34, 0.22],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.2, lz);
      group.add(leg);
    });
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 10), brassMat);
    mug.position.set(0.16, 0.5, 0.08);
    const candle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 0.1, 8),
      new THREE.MeshStandardMaterial({ color: 0xf5e8c8, roughness: 0.6 })
    );
    candle.position.set(-0.12, 0.5, -0.05);
    const wickGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xff8c24, emissiveIntensity: 2.2 })
    );
    wickGlow.position.set(-0.12, 0.56, -0.05);
    group.add(top, mug, candle, wickGlow);
  } else if (kind === 'bookshelf') {
    const frame = new THREE.Mesh(createBeveledRectGeo(0.88, 1.12, 0.32, 0.014), woodMat);
    frame.position.y = 0.56;
    const cornice = new THREE.Mesh(createBeveledRectGeo(0.94, 0.08, 0.36, 0.012), woodMat);
    cornice.position.y = 1.14;
    group.add(frame, cornice);
    const bookColors = [0x991b1b, 0x1e3a8a, 0x166534, 0x92400e, 0x581c87];
    for (let shelf = 0; shelf < 3; shelf++) {
      const sy = 0.26 + shelf * 0.3;
      for (let b = 0; b < 5; b++) {
        const book = new THREE.Mesh(
          createBeveledRectGeo(0.1, 0.22, 0.24, 0.008),
          new THREE.MeshStandardMaterial({
            color: bookColors[(shelf + b) % bookColors.length],
            roughness: 0.62,
          })
        );
        book.position.set(-0.28 + b * 0.14, sy, 0.07);
        group.add(book);
      }
    }
  } else if (kind === 'barrel') {
    const bPoints = [
      new THREE.Vector2(0.15, 0),
      new THREE.Vector2(0.205, 0.22),
      new THREE.Vector2(0.15, 0.44),
      new THREE.Vector2(0, 0.44),
    ];
    const bGeo = new THREE.LatheGeometry(bPoints, 16);
    const b1 = new THREE.Mesh(bGeo, woodMat);
    b1.position.set(-0.18, 0, -0.1);
    const hoop1 = new THREE.Mesh(new THREE.TorusGeometry(0.198, 0.014, 6, 16), darkIron);
    hoop1.rotation.x = Math.PI / 2;
    hoop1.position.set(-0.18, 0.22, -0.1);
    const hoop2 = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.012, 6, 16), darkIron);
    hoop2.rotation.x = Math.PI / 2;
    hoop2.position.set(-0.18, 0.36, -0.1);
    const crate = new THREE.Mesh(createBeveledRectGeo(0.38, 0.36, 0.38, 0.015), woodMat);
    crate.position.set(0.18, 0.18, 0.12);
    crate.rotation.y = 0.25;
    group.add(b1, hoop1, hoop2, crate);
  } else if (kind === 'altar') {
    const base = new THREE.Mesh(createBeveledRectGeo(0.88, 0.14, 0.66, 0.016), darkStone);
    base.position.y = 0.07;
    const pedestal = new THREE.Mesh(createBeveledRectGeo(0.66, 0.38, 0.44, 0.014), stoneMat);
    pedestal.position.y = 0.33;
    const slab = new THREE.Mesh(createBeveledRectGeo(0.84, 0.1, 0.6, 0.016), stoneMat);
    slab.position.y = 0.56;
    const cloth = new THREE.Mesh(
      createBeveledRectGeo(0.36, 0.48, 0.62, 0.012),
      new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.85 })
    );
    cloth.position.y = 0.38;
    const chalice = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.055, 0),
          new THREE.Vector2(0.02, 0.06),
          new THREE.Vector2(0.065, 0.14),
          new THREE.Vector2(0.052, 0.14),
          new THREE.Vector2(0, 0.08),
        ],
        14
      ),
      brassMat
    );
    chalice.position.y = 0.61;
    group.add(base, pedestal, slab, cloth, chalice);
  } else if (kind === 'throne') {
    const dais = new THREE.Mesh(createBeveledRectGeo(0.78, 0.12, 0.74, 0.016), darkStone);
    dais.position.y = 0.06;
    const seat = new THREE.Mesh(createBeveledRectGeo(0.52, 0.32, 0.46, 0.014), stoneMat);
    seat.position.set(0, 0.28, 0.04);
    const back = new THREE.Mesh(createBeveledRectGeo(0.56, 0.94, 0.14, 0.016), stoneMat);
    back.position.set(0, 0.62, -0.18);
    const armL = new THREE.Mesh(createBeveledRectGeo(0.1, 0.22, 0.44, 0.012), darkStone);
    armL.position.set(-0.24, 0.46, 0.02);
    const armR = new THREE.Mesh(createBeveledRectGeo(0.1, 0.22, 0.44, 0.012), darkStone);
    armR.position.set(0.24, 0.46, 0.02);
    const cushion = new THREE.Mesh(
      createBeveledRectGeo(0.4, 0.07, 0.36, 0.014),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8 })
    );
    cushion.position.set(0, 0.46, 0.05);
    const crownTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), brassMat);
    crownTop.position.set(0, 1.16, -0.18);
    group.add(dais, seat, back, armL, armR, cushion, crownTop);
  } else if (kind === 'bed') {
    const frame = new THREE.Mesh(createBeveledRectGeo(0.68, 0.18, 0.92, 0.014), woodMat);
    frame.position.y = 0.12;
    const headboard = new THREE.Mesh(createBeveledRectGeo(0.7, 0.52, 0.08, 0.014), woodMat);
    headboard.position.set(0, 0.28, -0.42);
    const mattress = new THREE.Mesh(
      createBeveledRectGeo(0.58, 0.14, 0.82, 0.018),
      new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.9 })
    );
    mattress.position.set(0, 0.26, 0);
    const pillow = new THREE.Mesh(
      createBeveledRectGeo(0.42, 0.07, 0.18, 0.02),
      new THREE.MeshStandardMaterial({ color: 0xf5f5f4, roughness: 0.85 })
    );
    pillow.position.set(0, 0.34, -0.27);
    const blanket = new THREE.Mesh(
      createBeveledRectGeo(0.6, 0.15, 0.52, 0.018),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.85 })
    );
    blanket.position.set(0, 0.27, 0.16);
    group.add(frame, headboard, mattress, pillow, blanket);
  } else if (kind === 'fireplace') {
    const hearth = new THREE.Mesh(createBeveledRectGeo(0.94, 0.12, 0.62, 0.015), darkStone);
    hearth.position.y = 0.06;
    const sideL = new THREE.Mesh(createBeveledRectGeo(0.22, 0.92, 0.46, 0.014), stoneMat);
    sideL.position.set(-0.34, 0.52, -0.05);
    const sideR = new THREE.Mesh(createBeveledRectGeo(0.22, 0.92, 0.46, 0.014), stoneMat);
    sideR.position.set(0.34, 0.52, -0.05);
    const back = new THREE.Mesh(createBeveledRectGeo(0.9, 1.12, 0.16, 0.014), darkStone);
    back.position.set(0, 0.62, -0.22);
    const mantle = new THREE.Mesh(createBeveledRectGeo(0.98, 0.14, 0.52, 0.016), woodMat);
    mantle.position.set(0, 1.02, -0.04);
    const charredWood = new THREE.MeshStandardMaterial({
      color: 0x3b2112,
      emissive: 0x4a1000,
      emissiveIntensity: 0.45,
      roughness: 0.92,
    });
    const emberBed = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.22, 1),
      new THREE.MeshStandardMaterial({
        color: 0x3b0800,
        emissive: 0xff3200,
        emissiveIntensity: 1.35,
        roughness: 0.9,
      })
    );
    emberBed.scale.set(1.25, 0.28, 0.82);
    emberBed.position.set(0, 0.14, 0.02);

    const log1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.44, 8), charredWood);
    log1.rotation.z = Math.PI / 2;
    log1.rotation.y = 0.18;
    log1.position.set(0, 0.17, 0.04);

    const log2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.38, 8), charredWood);
    log2.rotation.z = Math.PI / 2 - 0.18;
    log2.rotation.y = -0.35;
    log2.position.set(-0.04, 0.20, 0.0);

    const log3 = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.36, 8), charredWood);
    log3.rotation.z = Math.PI / 2 + 0.15;
    log3.rotation.y = 0.42;
    log3.position.set(0.05, 0.20, -0.02);

    flameMesh = createStylizedFlameGroup({
      radius: 0.17,
      height: 0.56,
      tongues: 5,
      sparks: 9,
      seed: 4.3,
    });
    flameMesh.position.set(0, 0.17, 0.02);
    pointLight = new THREE.PointLight(0xff7718, 3.8, 7.2, 1.7);
    pointLight.position.set(0, 0.54, 0.28);
    group.add(hearth, sideL, sideR, back, mantle, emberBed, log1, log2, log3, flameMesh, pointLight);
  } else if (kind === 'crystal') {
    const rockBase = new THREE.Mesh(new THREE.DodecahedronGeometry(0.27, 1), darkStone);
    rockBase.scale.set(1.2, 0.45, 1.2);
    rockBase.position.y = 0.08;
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.35,
      roughness: 0.12,
      metalness: 0.15,
      clearcoat: 1,
    });
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.8, 6), crystalMat);
    c1.position.set(0, 0.45, 0);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.54, 6), crystalMat);
    c2.position.set(-0.14, 0.3, 0.08);
    c2.rotation.z = 0.32;
    const c3 = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.46, 6), crystalMat);
    c3.position.set(0.14, 0.26, -0.06);
    c3.rotation.z = -0.35;
    pointLight = new THREE.PointLight(0x38bdf8, 2.5, 4.8, 1.8);
    pointLight.position.set(0, 0.65, 0);
    group.add(rockBase, c1, c2, c3, pointLight);
  } else if (kind === 'grave') {
    const mound = new THREE.Mesh(createBeveledRectGeo(0.58, 0.1, 0.78, 0.018), darkStone);
    mound.position.set(0, 0.05, 0.08);
    const headstone = new THREE.Mesh(createBeveledRectGeo(0.46, 0.56, 0.14, 0.016), stoneMat);
    headstone.position.set(0, 0.32, -0.24);
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.23, 0.14, 14, 1, false, 0, Math.PI),
      stoneMat
    );
    cap.rotation.x = Math.PI / 2;
    cap.rotation.z = Math.PI / 2;
    cap.position.set(0, 0.58, -0.24);
    group.add(mound, headstone, cap);
  } else if (kind === 'bridge') {
    const deck = new THREE.Mesh(createBeveledRectGeo(0.98, 0.12, 0.98, 0.015), woodMat);
    deck.position.y = 0.08;
    const railL = new THREE.Mesh(createBeveledRectGeo(0.08, 0.34, 0.96, 0.012), stoneMat);
    railL.position.set(-0.44, 0.24, 0);
    const railR = new THREE.Mesh(createBeveledRectGeo(0.08, 0.34, 0.96, 0.012), stoneMat);
    railR.position.set(0.44, 0.24, 0);
    group.add(deck, railL, railR);
  } else if (kind === 'fountain') {
    const basin = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.44, 0),
          new THREE.Vector2(0.46, 0.22),
          new THREE.Vector2(0.39, 0.22),
          new THREE.Vector2(0.36, 0.08),
          new THREE.Vector2(0, 0.08),
        ],
        16
      ),
      stoneMat
    );
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(0.37, 0.37, 0.04, 16),
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.08,
        metalness: 0.2,
        clearcoat: 1,
        transparent: true,
        opacity: 0.84,
      })
    );
    water.position.y = 0.18;
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.14, 0.64, 12), stoneMat);
    spire.position.y = 0.38;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.1, 0.12, 12), brassMat);
    bowl.position.y = 0.62;
    group.add(basin, water, spire, bowl);
  } else if (kind === 'fishing_rod') {
    const rodWood = new THREE.MeshStandardMaterial({ color: 0x80502e, roughness: 0.66 });
    const cork = new THREE.MeshStandardMaterial({ color: 0xc99a62, roughness: 0.9 });
    const bobberRed = new THREE.MeshStandardMaterial({ color: 0xd9503d, roughness: 0.4 });
    const stand = new THREE.Mesh(createBeveledRectGeo(0.72, 0.1, 0.32, 0.035), woodMat);
    stand.position.y = 0.05;
    group.add(stand);
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.025, 1.38, 8), rodWood);
      pole.position.set(side * 0.2, 0.78, -0.01);
      pole.rotation.z = side * -0.14;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.21, 8), cork);
      grip.position.set(side * 0.2, 0.2, -0.01);
      grip.rotation.z = side * -0.14;
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.055, 12), darkIron);
      reel.position.set(side * 0.2, 0.42, 0.06);
      reel.rotation.x = Math.PI / 2;
      const reelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.068, 10), brassMat);
      reelHub.position.copy(reel.position);
      reelHub.rotation.copy(reel.rotation);
      const guide = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.006, 5, 10), brassMat);
      guide.position.set(side * 0.25, 1.38, -0.01);
      guide.rotation.x = Math.PI / 2;
      const linePath = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.25, 1.36, -0.01),
        new THREE.Vector3(side * 0.22, 0.9, 0.08),
        new THREE.Vector3(side * 0.21, 0.5, 0.15),
        new THREE.Vector3(side * 0.22, 0.24, 0.2),
      ]);
      const line = new THREE.Mesh(new THREE.TubeGeometry(linePath, 12, 0.004, 4, false), cork);
      const bobber = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), bobberRed);
      bobber.scale.y = 1.45;
      bobber.position.set(side * 0.22, 0.22, 0.2);
      const bobberTip = new THREE.Mesh(new THREE.SphereGeometry(0.027, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf3e1bd, roughness: 0.6 }));
      bobberTip.position.set(side * 0.22, 0.255, 0.2);
      group.add(pole, grip, reel, reelHub, guide, line, bobber, bobberTip);
    }
  } else if (kind === 'fish_basket') {
    const basketMat = new THREE.MeshStandardMaterial({ color: 0x97623b, roughness: 0.9 });
    const basketBand = new THREE.MeshStandardMaterial({ color: 0x4c3021, roughness: 0.82 });
    const fishGold = new THREE.MeshStandardMaterial({ color: 0xd99547, roughness: 0.55 });
    const fishBlue = new THREE.MeshStandardMaterial({ color: 0x6da7a3, roughness: 0.52 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.34, 14, 1, true), basketMat);
    body.position.y = 0.19;
    const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.055, 14), woodMat);
    bottom.position.y = 0.035;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.026, 6, 18), woodMat);
    rim.position.y = 0.36;
    const lowBand = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.016, 5, 18), basketBand);
    lowBand.position.y = 0.1;
    group.add(body, bottom, rim, lowBand);
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * Math.PI * 2;
      const slat = new THREE.Mesh(createBeveledRectGeo(0.034, 0.29, 0.045, 0.006), basketMat);
      slat.position.set(Math.cos(angle) * 0.22, 0.19, Math.sin(angle) * 0.22);
      slat.rotation.y = -angle;
      group.add(slat);
    }
    const fishBodyGeo = new THREE.SphereGeometry(0.075, 9, 7);
    fishBodyGeo.scale(0.58, 0.62, 1.55);
    for (let i = 0; i < 3; i += 1) {
      const fish = new THREE.Mesh(fishBodyGeo, i === 1 ? fishBlue : fishGold);
      fish.position.set((i - 1) * 0.1, 0.34 + (i % 2) * 0.035, -0.015 + (i % 2) * 0.07);
      fish.rotation.y = (i - 1) * 0.42;
      fish.rotation.x = -0.28;
      group.add(fish);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.095, 5), i === 1 ? fishBlue : fishGold);
      tail.position.set((i - 1) * 0.1, 0.35 + (i % 2) * 0.035, -0.15 + (i % 2) * 0.07);
      tail.rotation.x = -Math.PI / 2;
      group.add(tail);
    }
  } else if (kind === 'fishing_net') {
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb9a37d, roughness: 0.95 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x765032, roughness: 0.78 });
    const left = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.036, 1.08, 8), poleMat);
    const right = left.clone();
    left.position.set(-0.38, 0.54, 0);
    right.position.set(0.38, 0.54, 0);
    const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.84, 8), poleMat);
    topBar.rotation.z = Math.PI / 2;
    topBar.position.set(0, 1.06, 0);
    const bottomBar = topBar.clone();
    bottomBar.position.y = 0.2;
    const netPositions: number[] = [];
    const cols = 8;
    const rows = 7;
    for (let x = 0; x <= cols; x += 1) {
      const px = -0.34 + (x / cols) * 0.68;
      netPositions.push(px, 0.24, 0.045, px, 1.01, 0.045);
    }
    for (let y = 0; y <= rows; y += 1) {
      const py = 0.24 + (y / rows) * 0.77;
      netPositions.push(-0.34, py, 0.045, 0.34, py, 0.045);
    }
    const netGeo = new THREE.BufferGeometry();
    netGeo.setAttribute('position', new THREE.Float32BufferAttribute(netPositions, 3));
    const net = new THREE.LineSegments(netGeo, ropeMat);
    group.add(left, right, topBar, bottomBar, net);
  } else if (kind === 'reeds') {
    const reedMat = new THREE.MeshStandardMaterial({ color: 0x547c3d, roughness: 0.92 });
    const leafMats = [
      new THREE.MeshStandardMaterial({ color: 0x71964b, roughness: 0.9, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: 0x91a84e, roughness: 0.9, side: THREE.DoubleSide }),
    ];
    const seedMat = new THREE.MeshStandardMaterial({ color: 0x76533a, roughness: 0.95 });
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      const radius = 0.1 + (i % 2) * 0.1;
      const height = 0.58 + (i % 3) * 0.13;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.016, height, 5), reedMat);
      stalk.position.set(x, height / 2, z);
      stalk.rotation.z = Math.cos(angle) * 0.1;
      const seed = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.021, 0.15, 7), seedMat);
      seed.position.set(x + Math.cos(angle) * 0.04, height + 0.055, z + Math.sin(angle) * 0.04);
      group.add(stalk, seed);
      for (let leaf = 0; leaf < 2; leaf += 1) {
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.36 + leaf * 0.04, 5), leafMats[(i + leaf) % leafMats.length]);
        blade.position.set(x + (leaf === 0 ? -0.06 : 0.06), 0.25 + leaf * 0.08, z + (leaf === 0 ? 0.04 : -0.04));
        blade.rotation.z = leaf === 0 ? 0.42 : -0.38;
        blade.rotation.x = angle * 0.25;
        group.add(blade);
      }
    }
  }

  const spit = kind === 'campfire' || kind === 'brazier' || kind === 'fireplace'
    ? createSpit(kind, { darkIron, brassMat }) : undefined;
  if (spit) {
    mergePropParts(spit.rack);
    mergePropParts(spit.spindle);
    group.add(spit.rack);
  }
  mergePropParts(group);
  group.userData.isTerrainProp = true;
  group.traverse((child) => {
    if (child instanceof THREE.Mesh && !(child.material instanceof THREE.ShaderMaterial)) {
      if (child.material instanceof THREE.MeshStandardMaterial) shadeProp(child.material);
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return { group, pointLight, flameMesh, spit };
}
