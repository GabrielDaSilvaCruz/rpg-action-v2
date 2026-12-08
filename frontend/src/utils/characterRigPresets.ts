import type { FootprintSize, RigAccessoryLine, RigConfig, RigPoint } from '../types/vtt';

export interface CharacterRigPreset {
  modelRotX?: number;
  modelRotY?: number;
  modelRotZ?: number;
  scaleMultiplier?: number;
  footprint?: FootprintSize;
  autoRig: boolean;
  /** True quando o proprio arquivo .glb ja foi normalizado em +Z com esqueleto UniRig (ignora modelRotY/rigConfig legados). */
  nativeNormalized?: boolean;
  rigConfig: RigConfig | null;
}

type Vec3Tuple = [number, number, number];

interface AccessorySpec {
  base: Vec3Tuple;
  tip: Vec3Tuple;
  radius?: number;
}

interface HumanoidSpec {
  chin: Vec3Tuple;
  chest: Vec3Tuple;
  groin: Vec3Tuple;
  armL: [Vec3Tuple, Vec3Tuple, Vec3Tuple]; // [shoulder, elbow, wrist]
  armR?: [Vec3Tuple, Vec3Tuple, Vec3Tuple]; // se omitido, espelha armL (x -> -x)
  legL: [Vec3Tuple, Vec3Tuple, Vec3Tuple]; // [knee, ankle, toe]
  legR?: [Vec3Tuple, Vec3Tuple, Vec3Tuple]; // se omitido, espelha legL (x -> -x)
  weaponR?: AccessorySpec;
  weaponL?: AccessorySpec;
  cape?: AccessorySpec;
}

const pt = ([x, y, z]: Vec3Tuple): RigPoint => ({ x, y, z });
const mirror = ([x, y, z]: Vec3Tuple): Vec3Tuple => [-x, y, z];

function extendAlong(a: Vec3Tuple, b: Vec3Tuple, factor: number): RigPoint {
  return {
    x: Number((b[0] + (b[0] - a[0]) * factor).toFixed(4)),
    y: Number(Math.min(0.99, Math.max(0.01, b[1] + (b[1] - a[1]) * factor)).toFixed(4)),
    z: Number((b[2] + (b[2] - a[2]) * factor).toFixed(4)),
  };
}

function acc(spec?: AccessorySpec): RigAccessoryLine | undefined {
  if (!spec) return undefined;
  return {
    enabled: true,
    base: pt(spec.base),
    tip: pt(spec.tip),
    radius: spec.radius,
  };
}

function buildRig(spec: HumanoidSpec): RigConfig {
  const [shL, elL, wrL] = spec.armL;
  const [shR, elR, wrR] = spec.armR ?? [mirror(shL), mirror(elL), mirror(wrL)];
  const [knL, anL, toL] = spec.legL;
  const [knR, anR, toR] = spec.legR ?? [mirror(knL), mirror(anL), mirror(toL)];

  return {
    enabled: true,
    chin: pt(spec.chin),
    chest: pt(spec.chest),
    groin: pt(spec.groin),
    shoulderL: pt(shL),
    elbowL: pt(elL),
    wristL: pt(wrL),
    handL: extendAlong(elL, wrL, 0.14),
    fingerL: extendAlong(elL, wrL, 0.28),
    shoulderR: pt(shR),
    elbowR: pt(elR),
    wristR: pt(wrR),
    handR: extendAlong(elR, wrR, 0.14),
    fingerR: extendAlong(elR, wrR, 0.28),
    kneeL: pt(knL),
    ankleL: pt(anL),
    toeL: pt(toL),
    kneeR: pt(knR),
    ankleR: pt(anR),
    toeR: pt(toR),
    ...(spec.weaponR ? { weaponR: acc(spec.weaponR) } : {}),
    ...(spec.weaponL ? { weaponL: acc(spec.weaponL) } : {}),
    ...(spec.cape ? { cape: acc(spec.cape) } : {}),
  };
}

/**
 * Configuracoes homologadas de frente (modelRotY), proporcao (scaleMultiplier) e esqueleto 3D
 * para todos os 56 personagens e monstros do catalogo.
 * Aplicadas automaticamente para que qualquer jogador possa jogar direto sem configurar nada.
 */
export const CHARACTER_RIG_PRESETS: Record<string, CharacterRigPreset> = {
  // ===== DEMONS & ANGELS =====
  'aetherion-nemesis-violet-seraph': {
    modelRotY: 0,
    scaleMultiplier: 1.35,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.45, 0.01],
      armL: [
        [0.11, 0.69, 0.01],
        [0.15, 0.56, 0.0],
        [0.18, 0.44, 0.04],
      ],
      armR: [
        [-0.11, 0.69, 0.01],
        [-0.13, 0.55, 0.01],
        [-0.14, 0.43, 0.05],
      ],
      legL: [
        [0.07, 0.26, 0.02],
        [0.08, 0.07, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponR: { base: [-0.14, 0.46, 0.05], tip: [0.08, 0.14, 0.36], radius: 0.06 },
    }),
  },

  'aetherion-nemesis-violet-seraph-purified': {
    modelRotY: 0,
    scaleMultiplier: 1.35,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.45, 0.01],
      armL: [
        [0.11, 0.69, 0.01],
        [0.15, 0.56, 0.0],
        [0.18, 0.44, 0.04],
      ],
      armR: [
        [-0.11, 0.69, 0.01],
        [-0.13, 0.55, 0.01],
        [-0.14, 0.43, 0.05],
      ],
      legL: [
        [0.07, 0.26, 0.02],
        [0.08, 0.07, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponR: { base: [-0.14, 0.46, 0.05], tip: [0.08, 0.14, 0.36], radius: 0.06 },
    }),
  },

  'fallen-angel-demon-knight': {
    modelRotY: 0,
    scaleMultiplier: 1.55,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.76, 0.02],
      chest: [0, 0.68, 0.01],
      groin: [0, 0.46, 0.01],
      armL: [
        [0.11, 0.67, 0.01],
        [0.16, 0.55, 0.01],
        [0.2, 0.44, 0.04],
      ],
      armR: [
        [-0.11, 0.67, 0.01],
        [-0.15, 0.55, 0.0],
        [-0.17, 0.44, 0.03],
      ],
      legL: [
        [0.07, 0.27, 0.03],
        [0.09, 0.07, 0.0],
        [0.09, 0.02, 0.07],
      ],
      weaponL: { base: [0.18, 0.48, 0.04], tip: [0.28, 0.14, 0.08], radius: 0.07 },
      cape: { base: [0, 0.66, -0.07], tip: [0, 0.12, -0.16], radius: 0.16 },
    }),
  },

  'nyxarion-nemesis-violet-eclipse': {
    modelRotY: 0,
    scaleMultiplier: 1.2,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.66, 0.02],
      chest: [0, 0.6, 0.01],
      groin: [0, 0.39, 0.0],
      armL: [
        [0.09, 0.59, 0.01],
        [0.12, 0.49, 0.02],
        [0.14, 0.41, 0.05],
      ],
      armR: [
        [-0.09, 0.59, 0.01],
        [-0.12, 0.49, 0.01],
        [-0.13, 0.4, 0.03],
      ],
      legL: [
        [0.06, 0.22, 0.02],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.06],
      ],
      weaponL: { base: [0.12, 0.46, 0.04], tip: [-0.28, 0.14, 0.06], radius: 0.09 },
      cape: { base: [0, 0.58, -0.07], tip: [0, 0.1, -0.16], radius: 0.16 },
    }),
  },

  'razghul-crimson-hornlord': {
    modelRotY: 0,
    scaleMultiplier: 0.88,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.03],
      chest: [0, 0.69, 0.02],
      groin: [0, 0.45, 0.0],
      armL: [
        [0.15, 0.69, 0.01],
        [0.2, 0.56, 0.0],
        [0.24, 0.44, 0.04],
      ],
      legL: [
        [0.09, 0.25, 0.02],
        [0.1, 0.06, 0.0],
        [0.1, 0.02, 0.08],
      ],
    }),
  },

  'varkessa-infernal-demoness': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.02],
      chest: [0, 0.69, 0.01],
      groin: [0, 0.47, 0.01],
      armL: [
        [0.1, 0.69, 0.01],
        [0.14, 0.56, -0.01],
        [0.17, 0.44, 0.01],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.07, 0.07, 0.0],
        [0.07, 0.02, 0.07],
      ],
      weaponL: { base: [0.17, 0.44, 0.01], tip: [0.21, 0.16, 0.04], radius: 0.06 },
      weaponR: { base: [-0.17, 0.44, 0.01], tip: [-0.21, 0.16, 0.04], radius: 0.06 },
      cape: { base: [0, 0.44, -0.08], tip: [0, 0.1, -0.18], radius: 0.11 },
    }),
  },

  'void-nemesis-abyssal-angel': {
    modelRotY: 0,
    scaleMultiplier: 0.92,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.46, 0.01],
      armL: [
        [0.11, 0.69, 0.01],
        [0.14, 0.56, 0.01],
        [0.15, 0.44, 0.02],
      ],
      armR: [
        [-0.11, 0.69, 0.01],
        [-0.15, 0.57, 0.02],
        [-0.18, 0.47, 0.04],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.08, 0.07, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponR: { base: [-0.21, 0.58, 0.04], tip: [-0.21, 0.04, 0.04], radius: 0.07 },
      cape: { base: [0, 0.66, -0.07], tip: [0, 0.1, -0.14], radius: 0.15 },
    }),
  },

  // ===== DRAGONS (NON-HUMANOID) =====
  dragon01: {
    modelRotY: 0,
    scaleMultiplier: 1.25,
    autoRig: false,
    rigConfig: null,
  },

  'skeleton-dragon': {
    modelRotY: 0,
    scaleMultiplier: 1.85,
    autoRig: false,
    rigConfig: null,
  },

  // ===== DWARF =====
  'dwarven-runesmith': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.76, 0.03],
      chest: [0, 0.67, 0.01],
      groin: [0, 0.43, 0.0],
      armL: [
        [0.2, 0.67, 0.0],
        [0.29, 0.56, -0.02],
        [0.34, 0.46, 0.05],
      ],
      armR: [
        [-0.2, 0.67, 0.0],
        [-0.28, 0.56, -0.02],
        [-0.33, 0.46, 0.05],
      ],
      legL: [
        [0.12, 0.25, 0.03],
        [0.13, 0.08, 0.0],
        [0.13, 0.03, 0.1],
      ],
      weaponR: { base: [-0.34, 0.46, 0.05], tip: [-0.36, 0.18, 0.1], radius: 0.11 },
    }),
  },

  // ===== ELVES =====
  'dark-elf-spellblade': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.01],
      chest: [0, 0.73, 0.0],
      groin: [0, 0.49, 0.0],
      armL: [
        [0.09, 0.73, 0.0],
        [0.13, 0.6, -0.01],
        [0.17, 0.48, 0.02],
      ],
      legL: [
        [0.07, 0.27, 0.01],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.06],
      ],
      weaponL: { base: [0.17, 0.48, 0.02], tip: [0.27, 0.18, 0.14], radius: 0.045 },
      weaponR: { base: [-0.17, 0.48, 0.02], tip: [-0.27, 0.18, 0.14], radius: 0.045 },
    }),
  },

  'high-elf-archer': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.81, 0.01],
      chest: [0, 0.74, 0.0],
      groin: [0, 0.5, 0.0],
      armL: [
        [0.085, 0.73, 0.0],
        [0.115, 0.6, -0.01],
        [0.125, 0.47, 0.02],
      ],
      legL: [
        [0.055, 0.28, 0.01],
        [0.055, 0.06, 0.0],
        [0.055, 0.02, 0.06],
      ],
    }),
  },

  'male-dark-elf-nightblade': {
    modelRotY: 0,
    scaleMultiplier: 1.15,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.01],
      chest: [0, 0.73, 0.0],
      groin: [0, 0.48, 0.01],
      armL: [
        [0.09, 0.72, 0.0],
        [0.14, 0.6, 0.0],
        [0.19, 0.5, 0.04],
      ],
      legL: [
        [0.065, 0.29, 0.03],
        [0.065, 0.11, 0.0],
        [0.065, 0.07, 0.07],
      ],
      weaponL: { base: [0.19, 0.5, 0.04], tip: [0.28, 0.37, 0.14], radius: 0.045 },
      weaponR: { base: [-0.19, 0.5, 0.04], tip: [-0.28, 0.37, 0.14], radius: 0.045 },
      cape: { base: [0, 0.72, -0.06], tip: [0, 0.25, -0.32], radius: 0.16 },
    }),
  },

  'male-elf-warrior': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.01],
      chest: [0, 0.73, 0.0],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.095, 0.72, 0.0],
        [0.125, 0.58, -0.01],
        [0.135, 0.45, 0.03],
      ],
      legL: [
        [0.06, 0.27, 0.02],
        [0.07, 0.07, 0.0],
        [0.07, 0.02, 0.07],
      ],
      cape: { base: [0, 0.65, -0.06], tip: [0, 0.15, -0.14], radius: 0.13 },
    }),
  },

  // ===== FEMALE HEROES & WITCHES =====
  'astravyne-ivory-bloodlancer': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.48, 0.01],
      armL: [
        [0.09, 0.7, 0.01],
        [0.13, 0.58, 0.0],
        [0.15, 0.46, 0.03],
      ],
      armR: [
        [-0.09, 0.7, 0.01],
        [-0.12, 0.57, 0.0],
        [-0.13, 0.45, 0.02],
      ],
      legL: [
        [0.06, 0.27, 0.02],
        [0.06, 0.07, 0.0],
        [0.06, 0.02, 0.07],
      ],
      weaponL: { base: [0.11, 0.96, -0.02], tip: [0.2, 0.08, 0.12], radius: 0.05 },
    }),
  },

  'blade-dancer-rogue': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.06],
      chest: [0, 0.72, 0.03],
      groin: [0, 0.45, -0.04],
      armL: [
        [0.1, 0.72, 0.03],
        [0.12, 0.65, 0.16],
        [0.09, 0.6, 0.3],
      ],
      armR: [
        [-0.1, 0.72, 0.03],
        [-0.12, 0.64, 0.16],
        [-0.09, 0.58, 0.28],
      ],
      legL: [
        [0.16, 0.29, 0.08],
        [0.16, 0.08, 0.04],
        [0.16, 0.02, 0.12],
      ],
      legR: [
        [-0.12, 0.28, -0.02],
        [-0.12, 0.08, -0.1],
        [-0.12, 0.02, -0.02],
      ],
      weaponL: { base: [0.09, 0.6, 0.3], tip: [0.06, 0.52, 0.46], radius: 0.05 },
      weaponR: { base: [-0.09, 0.58, 0.28], tip: [-0.28, 0.48, 0.16], radius: 0.05 },
    }),
  },

  'dark-forest-witch': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.73, 0.12],
      chest: [0, 0.65, 0.04],
      groin: [0, 0.43, -0.02],
      armL: [
        [0.1, 0.65, 0.04],
        [0.12, 0.52, 0.03],
        [0.11, 0.4, 0.07],
      ],
      legL: [
        [0.07, 0.24, 0.02],
        [0.07, 0.07, -0.01],
        [0.07, 0.02, 0.06],
      ],
      cape: { base: [0, 0.65, -0.05], tip: [0, 0.1, -0.24], radius: 0.16 },
    }),
  },

  'dark-sorceress': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.01],
      chest: [0, 0.71, 0.0],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.1, 0.7, 0.0],
        [0.16, 0.59, 0.0],
        [0.23, 0.5, 0.05],
      ],
      armR: [
        [-0.1, 0.7, 0.0],
        [-0.16, 0.6, 0.02],
        [-0.21, 0.55, 0.11],
      ],
      legL: [
        [0.065, 0.27, 0.02],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.07],
      ],
      weaponR: { base: [-0.2, 0.96, 0.16], tip: [-0.23, 0.08, 0.06], radius: 0.065 },
      cape: { base: [0, 0.68, -0.07], tip: [0, 0.08, -0.22], radius: 0.18 },
    }),
  },

  'draevyra-scarlet-oathblade': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.1, 0.7, 0.01],
        [0.14, 0.57, 0.0],
        [0.17, 0.46, 0.03],
      ],
      armR: [
        [-0.1, 0.7, 0.01],
        [-0.14, 0.57, 0.01],
        [-0.16, 0.45, 0.04],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.08, 0.07, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponR: { base: [-0.16, 0.46, 0.04], tip: [0.18, 0.12, 0.18], radius: 0.05 },
      cape: { base: [0, 0.69, -0.07], tip: [0, 0.1, -0.24], radius: 0.18 },
    }),
  },

  'eirvana-barbarian': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.73, 0.01],
      groin: [0, 0.49, 0.01],
      armL: [
        [0.11, 0.73, 0.01],
        [0.18, 0.78, -0.01],
        [0.16, 0.84, -0.02],
      ],
      armR: [
        [-0.11, 0.73, 0.01],
        [-0.18, 0.78, -0.01],
        [-0.16, 0.84, -0.02],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.09, 0.07, 0.0],
        [0.09, 0.02, 0.07],
      ],
      weaponR: { base: [-0.34, 0.86, -0.03], tip: [0.3, 0.85, -0.03], radius: 0.09 },
    }),
  },

  'skaldreya-shieldmaiden-barbarian': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.73, 0.01],
      groin: [0, 0.49, 0.0],
      armL: [
        [0.1, 0.73, 0.01],
        [0.15, 0.6, 0.01],
        [0.17, 0.5, 0.06],
      ],
      armR: [
        [-0.1, 0.73, 0.01],
        [-0.14, 0.6, 0.0],
        [-0.15, 0.48, 0.03],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.08, 0.07, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponL: { base: [0.21, 0.66, 0.04], tip: [0.21, 0.36, 0.04], radius: 0.14 },
      weaponR: { base: [-0.14, 0.5, 0.03], tip: [-0.28, 0.34, 0.12], radius: 0.065 },
    }),
  },

  // ===== GOBLIN & GUARDS =====
  'goblin-shaman': {
    modelRotY: 0,
    scaleMultiplier: 0.88,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.74, 0.05],
      chest: [0, 0.65, 0.02],
      groin: [0, 0.42, 0.0],
      armL: [
        [0.14, 0.64, 0.02],
        [0.19, 0.5, 0.01],
        [0.22, 0.38, 0.04],
      ],
      armR: [
        [-0.14, 0.64, 0.02],
        [-0.19, 0.56, 0.06],
        [-0.19, 0.62, 0.16],
      ],
      legL: [
        [0.09, 0.24, 0.03],
        [0.09, 0.07, 0.0],
        [0.09, 0.02, 0.08],
      ],
      weaponR: { base: [-0.21, 0.95, 0.17], tip: [-0.17, 0.06, 0.15], radius: 0.075 },
    }),
  },

  'royal-guard-kingslayer': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.72, 0.01],
        [0.14, 0.58, 0.0],
        [0.15, 0.45, 0.02],
      ],
      legL: [
        [0.07, 0.26, 0.02],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
    }),
  },

  // ===== HUMANS =====
  'arbalest-marksman-ranger': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.71, 0.01],
        [0.14, 0.58, 0.06],
        [0.08, 0.56, 0.2],
      ],
      armR: [
        [-0.11, 0.71, 0.01],
        [-0.14, 0.58, 0.04],
        [-0.08, 0.55, 0.16],
      ],
      legL: [
        [0.08, 0.26, 0.02],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.07],
      ],
      weaponR: { base: [-0.04, 0.56, 0.1], tip: [0.02, 0.52, 0.46], radius: 0.14 },
      cape: { base: [0, 0.71, -0.08], tip: [0, 0.18, -0.18], radius: 0.15 },
    }),
  },

  'aurencast-ivory-oathkeeper': {
    modelRotY: 0,
    scaleMultiplier: 1.06,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.72, 0.01],
        [0.14, 0.6, 0.06],
        [0.05, 0.56, 0.16],
      ],
      armR: [
        [-0.11, 0.72, 0.01],
        [-0.14, 0.6, 0.06],
        [-0.05, 0.56, 0.16],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.08, 0.07, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponR: { base: [0, 0.6, 0.16], tip: [0, 0.04, 0.16], radius: 0.06 },
      cape: { base: [0, 0.71, -0.07], tip: [0, 0.06, -0.26], radius: 0.22 },
    }),
  },

  'blood-priest-cleric': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.71, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.1, 0.7, 0.01],
        [0.14, 0.57, 0.01],
        [0.16, 0.45, 0.04],
      ],
      legL: [
        [0.07, 0.26, 0.02],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.07],
      ],
      cape: { base: [0, 0.7, -0.07], tip: [0, 0.14, -0.22], radius: 0.2 },
    }),
  },

  'dark-necromancer': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.71, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.11, 0.7, 0.01],
        [0.16, 0.58, 0.01],
        [0.2, 0.47, 0.04],
      ],
      armR: [
        [-0.11, 0.7, 0.01],
        [-0.17, 0.58, 0.02],
        [-0.21, 0.54, 0.08],
      ],
      legL: [
        [0.07, 0.26, 0.02],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponR: { base: [-0.23, 0.96, 0.08], tip: [-0.21, 0.06, 0.06], radius: 0.075 },
      cape: { base: [0, 0.7, -0.07], tip: [0, 0.1, -0.2], radius: 0.18 },
    }),
  },

  'fallen-paladin': {
    // Ja alinhado para +Z e normalizado em A-Pose com esqueleto nativo UniRig
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.71, 0.01],
        [0.15, 0.58, 0.01],
        [0.16, 0.47, 0.04],
      ],
      armR: [
        [-0.11, 0.71, 0.01],
        [-0.14, 0.58, 0.0],
        [-0.15, 0.45, 0.02],
      ],
      legL: [
        [0.07, 0.27, 0.02],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponL: { base: [0.17, 0.52, 0.04], tip: [0.19, 0.04, 0.05], radius: 0.048 },
      cape: { base: [0, 0.7, -0.09], tip: [0, 0.14, -0.18], radius: 0.14 },
    }),
  },

  'korvaden-runebound-axemaster': {
    modelRotY: 0,
    scaleMultiplier: 1.08,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.46, 0.0],
      armL: [
        [0.13, 0.69, 0.01],
        [0.18, 0.56, 0.04],
        [0.2, 0.45, 0.12],
      ],
      armR: [
        [-0.13, 0.69, 0.01],
        [-0.17, 0.56, 0.01],
        [-0.19, 0.45, 0.04],
      ],
      legL: [
        [0.09, 0.26, 0.02],
        [0.1, 0.07, 0.0],
        [0.1, 0.02, 0.08],
      ],
      weaponL: { base: [0.18, 0.5, 0.14], tip: [0.28, 0.3, 0.34], radius: 0.12 },
      cape: { base: [0, 0.69, -0.08], tip: [-0.12, 0.12, -0.32], radius: 0.22 },
    }),
  },

  'night-hunter-assassin': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.01],
      chest: [0, 0.72, 0.0],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.1, 0.71, 0.0],
        [0.13, 0.57, 0.0],
        [0.14, 0.44, 0.02],
      ],
      legL: [
        [0.07, 0.26, 0.01],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
    }),
  },

  ugar: {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.71, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.11, 0.7, 0.01],
        [0.16, 0.58, 0.0],
        [0.24, 0.54, 0.06],
      ],
      legL: [
        [0.08, 0.26, 0.02],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.07],
      ],
    }),
  },

  'witch-hunter': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.77, 0.02],
      chest: [0, 0.7, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.1, 0.69, 0.01],
        [0.13, 0.56, 0.0],
        [0.14, 0.43, 0.02],
      ],
      legL: [
        [0.06, 0.26, 0.01],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.07],
      ],
    }),
  },

  // ===== HUMANOIDS & MINIONS =====
  hollowmourn: {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.1, 0.71, 0.01],
        [0.14, 0.6, 0.04],
        [0.16, 0.63, 0.14],
      ],
      armR: [
        [-0.1, 0.71, 0.01],
        [-0.12, 0.57, 0.0],
        [-0.13, 0.44, 0.02],
      ],
      legL: [
        [0.065, 0.26, 0.02],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.07],
      ],
      weaponL: { base: [0.18, 0.8, 0.15], tip: [0.1, 0.06, 0.12], radius: 0.055 },
      cape: { base: [0, 0.7, -0.07], tip: [0, 0.08, -0.14], radius: 0.15 },
    }),
  },

  'mr-wolf': {
    modelRotY: 0,
    scaleMultiplier: 1.06,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.76, 0.03],
      chest: [0, 0.69, 0.01],
      groin: [0, 0.46, 0.0],
      armL: [
        [0.11, 0.68, 0.01],
        [0.16, 0.56, 0.01],
        [0.21, 0.46, 0.04],
      ],
      legL: [
        [0.08, 0.26, 0.02],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.08],
      ],
      weaponR: { base: [-0.21, 0.46, 0.04], tip: [-0.26, 0.14, 0.16], radius: 0.055 },
      cape: { base: [0, 0.68, -0.07], tip: [0, 0.14, -0.26], radius: 0.2 },
    }),
  },

  'ossuary-knight-horror': {
    modelRotY: 0,
    scaleMultiplier: 1.08,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.71, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.12, 0.7, 0.0],
        [0.2, 0.58, 0.0],
        [0.27, 0.47, 0.02],
      ],
      legL: [
        [0.09, 0.26, 0.01],
        [0.11, 0.06, 0.0],
        [0.11, 0.02, 0.08],
      ],
    }),
  },

  'cursed-skeleton-knight': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.71, 0.0],
        [0.16, 0.58, 0.0],
        [0.19, 0.46, 0.02],
      ],
      legL: [
        [0.08, 0.26, 0.01],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.07],
      ],
      cape: { base: [0, 0.72, -0.07], tip: [0, 0.22, -0.14], radius: 0.14 },
    }),
  },

  'plague-doctor-cultist': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.71, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.095, 0.7, 0.01],
        [0.13, 0.57, 0.01],
        [0.14, 0.45, 0.03],
      ],
      armR: [
        [-0.095, 0.7, 0.01],
        [-0.15, 0.6, 0.02],
        [-0.21, 0.52, 0.05],
      ],
      legL: [
        [0.06, 0.26, 0.01],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.07],
      ],
      weaponR: { base: [-0.22, 0.56, 0.05], tip: [-0.22, 0.04, 0.05], radius: 0.055 },
    }),
  },

  // ===== MONSTERS (NON-HUMANOID / NATIVE-ANIM / BOSSES) =====
  'elemental-spider': {
    modelRotY: 0,
    scaleMultiplier: 1.1,
    autoRig: false,
    rigConfig: null,
  },

  'gorethrax-cerberus': {
    modelRotY: 0,
    scaleMultiplier: 1.1,
    autoRig: false,
    rigConfig: null,
  },

  'mimic-chest-monster': {
    modelRotY: 0,
    scaleMultiplier: 1.0,
    autoRig: false,
    rigConfig: null,
  },

  'minotaur-berserker': {
    // Possui animacoes nativas no GLB (Warrior_Walk, Warrior_Idle)
    modelRotY: 0,
    scaleMultiplier: 0.88,
    autoRig: false,
    rigConfig: null,
  },

  'scourger-beast': {
    // Possui animacoes nativas no GLB (Idle, Walk, Plunge Attack, Rear Attack)
    modelRotY: 0,
    scaleMultiplier: 1.38,
    autoRig: false,
    rigConfig: null,
  },

  'vulkaros-emberforged-golem': {
    modelRotY: 0,
    scaleMultiplier: 1.15,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.82, 0.04],
      chest: [0, 0.72, 0.02],
      groin: [0, 0.44, 0.0],
      armL: [
        [0.21, 0.72, 0.01],
        [0.31, 0.56, 0.0],
        [0.35, 0.4, 0.05],
      ],
      legL: [
        [0.12, 0.24, 0.02],
        [0.13, 0.07, 0.0],
        [0.13, 0.02, 0.09],
      ],
    }),
  },

  'werewolf-awil': {
    // Quadrupede (quatro patas): nao aplicar rig humanoide bipede
    modelRotY: 0,
    scaleMultiplier: 1.55,
    autoRig: false,
    rigConfig: null,
  },

  'werewolf-howling': {
    modelRotY: 0,
    scaleMultiplier: 1.2,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.14],
      chest: [0, 0.71, 0.06],
      groin: [0, 0.45, -0.02],
      armL: [
        [0.16, 0.71, 0.05],
        [0.31, 0.69, 0.02],
        [0.45, 0.62, 0.02],
      ],
      legL: [
        [0.11, 0.29, 0.08],
        [0.12, 0.1, -0.05],
        [0.12, 0.02, 0.06],
      ],
    }),
  },

  // ===== NPCS =====
  blacksmith: {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.12, 0.71, 0.0],
        [0.16, 0.58, 0.0],
        [0.18, 0.45, 0.02],
      ],
      legL: [
        [0.07, 0.26, 0.01],
        [0.075, 0.06, 0.0],
        [0.075, 0.02, 0.07],
      ],
    }),
  },

  innkeeper: {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.11, 0.71, 0.0],
        [0.14, 0.57, 0.0],
        [0.14, 0.45, 0.03],
      ],
      legL: [
        [0.07, 0.26, 0.01],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
    }),
  },

  'shadow-monk': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.01],
      chest: [0, 0.72, 0.0],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.1, 0.71, 0.0],
        [0.14, 0.58, 0.0],
        [0.16, 0.45, 0.02],
      ],
      legL: [
        [0.07, 0.26, 0.01],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
      cape: { base: [-0.16, 0.92, -0.06], tip: [0.24, 0.28, -0.06], radius: 0.06 },
    }),
  },

  'velorissa-court-duchess': {
    modelRotY: 0,
    scaleMultiplier: 1.02,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.49, 0.0],
      armL: [
        [0.095, 0.71, 0.0],
        [0.13, 0.58, 0.0],
        [0.14, 0.46, 0.02],
      ],
      legL: [
        [0.055, 0.27, 0.01],
        [0.055, 0.06, 0.0],
        [0.055, 0.02, 0.06],
      ],
      cape: { base: [0, 0.62, -0.07], tip: [0, 0.12, -0.14], radius: 0.14 },
    }),
  },

  'warrior-king': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.71, 0.01],
        [0.15, 0.58, 0.01],
        [0.16, 0.46, 0.03],
      ],
      legL: [
        [0.07, 0.26, 0.01],
        [0.08, 0.06, 0.0],
        [0.08, 0.02, 0.07],
      ],
      weaponL: { base: [0.17, 0.52, 0.03], tip: [0.17, 0.05, 0.03], radius: 0.05 },
      cape: { base: [0, 0.71, -0.07], tip: [0, 0.08, -0.16], radius: 0.17 },
    }),
  },

  // ===== ORCS =====
  'female-orc-verdant-berserker': {
    modelRotY: 0,
    scaleMultiplier: 1.08,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.73, 0.01],
      groin: [0, 0.5, 0.0],
      armL: [
        [0.1, 0.73, 0.01],
        [0.16, 0.64, -0.01],
        [0.11, 0.56, 0.02],
      ],
      armR: [
        [-0.1, 0.73, 0.01],
        [-0.19, 0.77, 0.0],
        [-0.16, 0.84, 0.01],
      ],
      legL: [
        [0.09, 0.28, 0.02],
        [0.11, 0.07, 0.0],
        [0.11, 0.02, 0.07],
      ],
      weaponR: { base: [-0.16, 0.84, 0.01], tip: [-0.22, 0.78, -0.14], radius: 0.1 },
    }),
  },

  'orc-warchief': {
    modelRotY: 0,
    scaleMultiplier: 1.35,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.03],
      chest: [0, 0.7, 0.02],
      groin: [0, 0.44, 0.0],
      armL: [
        [0.19, 0.7, 0.01],
        [0.27, 0.56, 0.0],
        [0.32, 0.44, 0.04],
      ],
      armR: [
        [-0.19, 0.7, 0.01],
        [-0.26, 0.56, 0.0],
        [-0.29, 0.43, 0.03],
      ],
      legL: [
        [0.12, 0.24, 0.02],
        [0.13, 0.07, 0.0],
        [0.13, 0.02, 0.09],
      ],
      weaponR: { base: [-0.27, 0.46, 0.03], tip: [-0.48, 0.22, 0.08], radius: 0.12 },
    }),
  },

  // ===== UNDEAD =====
  'skeletal-lich-king': {
    modelRotY: 0,
    scaleMultiplier: 1.08,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.11, 0.71, 0.01],
        [0.16, 0.59, 0.02],
        [0.2, 0.56, 0.09],
      ],
      armR: [
        [-0.11, 0.71, 0.01],
        [-0.17, 0.59, 0.01],
        [-0.22, 0.48, 0.05],
      ],
      legL: [
        [0.075, 0.26, 0.02],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.07],
      ],
      weaponL: { base: [0.23, 0.9, 0.1], tip: [0.19, 0.05, 0.06], radius: 0.07 },
      cape: { base: [0, 0.7, -0.07], tip: [0, 0.1, -0.22], radius: 0.18 },
    }),
  },

  'vampire-countess': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.8, 0.02],
      chest: [0, 0.73, 0.01],
      groin: [0, 0.49, 0.0],
      armL: [
        [0.09, 0.72, 0.01],
        [0.14, 0.6, 0.0],
        [0.2, 0.52, 0.04],
      ],
      legL: [
        [0.06, 0.27, 0.01],
        [0.06, 0.06, 0.0],
        [0.06, 0.02, 0.06],
      ],
      cape: { base: [0, 0.72, -0.07], tip: [0, 0.08, -0.18], radius: 0.18 },
    }),
  },

  'vampire-lord': {
    modelRotY: 0,
    scaleMultiplier: 1.04,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.79, 0.02],
      chest: [0, 0.72, 0.01],
      groin: [0, 0.48, 0.0],
      armL: [
        [0.1, 0.71, 0.01],
        [0.14, 0.58, 0.0],
        [0.16, 0.46, 0.03],
      ],
      legL: [
        [0.065, 0.26, 0.01],
        [0.07, 0.06, 0.0],
        [0.07, 0.02, 0.07],
      ],
      cape: { base: [0, 0.7, -0.07], tip: [0, 0.08, -0.14], radius: 0.14 },
    }),
  },

  'verdant-reaper-green-harbinger': {
    modelRotY: 0,
    scaleMultiplier: 1.12,
    autoRig: true,
    nativeNormalized: true,
    rigConfig: buildRig({
      chin: [0, 0.78, 0.02],
      chest: [0, 0.71, 0.01],
      groin: [0, 0.47, 0.0],
      armL: [
        [0.12, 0.71, 0.01],
        [0.15, 0.6, 0.08],
        [0.15, 0.61, 0.2],
      ],
      armR: [
        [-0.12, 0.71, 0.01],
        [-0.17, 0.59, 0.04],
        [-0.18, 0.52, 0.1],
      ],
      legL: [
        [0.08, 0.26, 0.02],
        [0.09, 0.06, 0.0],
        [0.09, 0.02, 0.07],
      ],
      weaponR: { base: [-0.18, 0.94, 0.08], tip: [-0.22, 0.06, 0.06], radius: 0.12 },
      cape: { base: [0, 0.7, -0.08], tip: [0, 0.08, -0.22], radius: 0.2 },
    }),
  },
};
