import * as T from 'three';
import type { ModularEquipmentConfig, Regalia } from '../types/vtt';
import { Ornament } from './heroOrnaments';

import { surface, jewel } from './ornamentSurface';
import { closedHelm, isRelic } from './heroLineages';
import { makeVisor, makeCuirass, makeFauld, makeSpaulder, makeLimb, addCape } from './relicArmor';
import { capes as dyes, capeOf } from './capeCatalog';
const { sin, cos, PI } = Math;
const sides = [-1, 1];

function hat(style: 'astral' | 'crimson') {
  const item = new Ornament();
  const dye = dyes[style],
    { metal, cloth, lining } = dye;
  const red = style === 'crimson';
  // Crown bends backwards, with a rolled, asymmetric brim.
  const profile = [
    [0.116, 0.166, 0, lining],
    [0.245, 0.158, 0, lining],
    [0.303, 0.154, 0, cloth],
    [0.31, 0.16, 0, metal],
    [0.309, 0.168, 0, metal],
    [0.298, 0.169, 0, cloth],
    [0.266, 0.17, 0, cloth],
    [0.257, 0.17, 0, metal],
    [0.25, 0.17, 0, cloth],
    [0.154, 0.188, 0, cloth],
    [0.155, 0.19, 0, metal],
    [0.153, 0.196, 0, lining],
    [0.14, 0.237, 0, lining],
    [0.14, 0.241, 0, metal],
    [0.133, 0.248, 0, cloth],
    [0.119, 0.272, 0, cloth],
    [0.111, 0.28, 0, lining],
    [0.116, 0.294, 0, cloth],
    [0.072, 0.389, -0.032, cloth],
    [0.058, 0.407, -0.048, lining],
    [0.06, 0.42, -0.056, cloth],
    [0.027, 0.451, -0.111, cloth],
    [0.002, 0.427, -0.183, cloth],
  ];
  item.add(
    surface(48, profile.length, (u, j) => {
      const [r, y, dx, c] = profile[j],
        a = u * 2 * PI;
      const wave = Math.max(0, (r - 0.148) * 6) * (0.05 * sin(a) + 0.027 * cos(3 * a + 0.4));
      const fold = sin(6 * a + 8 * y);
      return [
        [
          r * sin(a) * (red ? 1 : 0.91) + dx,
          y + wave + 0.008 * sin(2 * a) - (red ? Math.max(y - 0.25, 0) * 0.38 : 0),
          r * cos(a) * (1 + 0.03 * fold) + dx * 0.32,
        ],
        c,
        0.88 + 0.12 * fold,
      ];
    }),
    cloth,
  );
  jewel(item, [0, 0.218, 0.157], 0.047, dye);
  for (const s of sides) {
    item.branch(
      [
        [0, 0.21, 0.153],
        [s * 0.056, 0.218, 0.147],
        [s * 0.11, 0.257, 0.095],
      ],
      0.009,
      metal,
    );
    for (let i = 1; i <= 5; i++) {
      const a = s * i * 0.46;
      item.add(new T.OctahedronGeometry(0.01).scale(1, 1.45, 1), metal, [
        sin(a) * 0.148,
        0.216,
        cos(a) * 0.149,
      ]);
    }
  }
  if (!red) {
    item.add(new T.TorusGeometry(0.037, 0.005, 6, 24), metal, [-0.18, 0.389, -0.057]);
    jewel(item, [-0.18, 0.382, -0.057], 0.02, dye);
  }
  // Forro preso à aba, aberto no rosto. A borda traseira entra na gola
  // mesmo quando o personagem inclina a cabeça para correr.
  item.add(
    surface(28, 5, (u, j) => {
      const a = PI + (u - 0.5) * 3.12;
      const t = j / 4;
      const r = 0.126 + 0.008 * sin(PI * t) + 0.003 * cos(12 * a);
      const drop = 0.096 + 0.115 * cos(a) ** 2;
      return [
        [r * sin(a), 0.17 - drop * t, r * cos(a) - 0.017],
        j === 4 ? lining : cloth,
        0.68 + 0.12 * cos(12 * a),
      ];
    }),
    cloth,
  );
  const mesh = item.finish('Chapéu', true)!;
  mesh.geometry.translate(0, -0.028, 0);
  return mesh;
}

function helm(style: 'bone') {
  const item = new Ornament();
  const dye = dyes[style],
    { metal, stone, lining } = dye;
  const bone = style === 'bone';
  const rings = [
    [0.068, -0.038, lining],
    [0.1, -0.006, metal],
    [0.106, 0.003, lining],
    [0.128, 0.086, lining],
    [0.121, 0.113, 0x090912],
    [0.138, 0.135, metal],
    [0.139, 0.143, lining],
    [0.123, 0.205, lining],
    [0.106, 0.232, metal],
    [0.104, 0.24, lining],
    [0.065, 0.271, lining],
    [0, 0.287, lining],
  ];
  item.add(
    surface(36, rings.length, (u, j) => {
      const [r, y, c] = rings[j],
        a = u * 2 * PI;
      const front = Math.max(0, cos(a));
      return [
        [r * sin(a), y - 0.025 * front ** 8, r * cos(a) * 1.14 + 0.038 * front ** 6],
        c,
        0.95 + 0.22 * cos(12 * a),
      ];
    }),
    lining,
  );
  for (const s of sides) {
    item.add(
      new T.OctahedronGeometry(0.05).scale(1, 0.18, 0.17),
      stone,
      [s * 0.051, 0.088, 0.161],
      [0, s * 0.53, s * 0.28],
    );
    item.branch(
      [
        [s * 0.004, 0.094, 0.193],
        [s * 0.072, 0.138, 0.145],
        [s * 0.132, 0.19, 0.065],
      ],
      0.016,
      metal,
    );
    if (bone) {
      item.branch(
        [
          [s * 0.096, 0.16, 0.023],
          [s * 0.161, 0.245, 0],
          [s * 0.178, 0.34, -0.04],
          [s * 0.143, 0.422, -0.016],
        ],
        0.048,
        metal,
      );
      item.branch(
        [
          [s * 0.15, 0.24, 0],
          [s * 0.207, 0.279, -0.035],
          [s * 0.235, 0.33, -0.071],
        ],
        0.023,
        metal,
      );
      item.add(
        new T.OctahedronGeometry(0.064).scale(0.74, 0.63, 0.38),
        metal,
        [s * 0.067, 0.044, 0.135],
        [0, s * 0.5, s * 0.38],
      );
    }
  }
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.42;
    const h = (i % 2 === 0 ? 0.12 : 0.072) * (bone ? 0.67 : 1);
    item.add(
      new T.OctahedronGeometry(1).scale(0.034, h, 0.023),
      i % 2 ? metal : 0x585668,
      [0.127 * sin(a), 0.212 + h * 0.54, 0.145 * cos(a)],
      [0, a, -a * 0.19],
    );
    item.add(
      new T.OctahedronGeometry(1).scale(0.009, bone ? 0.042 : 0.056, 0.014),
      bone ? metal : 0x635969,
      [i * 0.017, 0.016, 0.169 - 0.003 * i * i],
      [0, 0, -i * 0.05],
    );
  }
  jewel(item, [0, 0.158, 0.182], 0.036, dye);
  return item.finish('Elmo', false)!;
}

function mantle(style: Regalia, female: boolean, light: boolean) {
  const item = new Ornament();
  const dye = dyes[style],
    { metal, cloth, lining } = dye;

  const wide = female ? 0.93 : 1.19;
  if (light) {
    item.add(new T.CylinderGeometry(0.063, 0.073, 0.036, 32, 1, true), lining, [0, 0.022, 0]);
    for (const h of [0.004, 0.039]) {
      item.add(new T.TorusGeometry(h < 0.01 ? 0.073 : 0.063, 0.004, 6, 28), metal, [0, h, 0], [PI / 2, 0, 0]);
    }
    jewel(item, [0, 0.003, 0.077], 0.026, dye);
  } else {
    // Raised collar at the back of the neck, pointed yoke at the chest.
    const rows = [
      [0.166, 0.153, metal],
      [0.166, 0.14, cloth],
      [0.115, 0.017, lining],
      [0.105, 0.011, metal],
      [0.119, 0.004, cloth],
      [0.19, -0.008, cloth],
      [0.211, -0.022, lining],
      [0.228, -0.036, cloth],
      [0.24, -0.056, cloth],
      [0.246, -0.065, metal],
      [0.247, -0.072, metal],
      [0.246, -0.083, lining],
    ];
    item.add(
      surface(48, rows.length, (u, j) => {
        const a = u * 2 * PI,
          [r, y, c] = rows[j],
          front = Math.max(0, cos(a));
        const fall = j / (rows.length - 1);
        const collar = style === 'crimson' || style === 'astral' ? 0.78 : 1;
        const height = y > 0.02 ? y * (1 - front ** 0.45) * collar : y;
        return [
          [
            sin(a) * r * wide,
            height -
              0.148 * fall * front ** 4 -
              0.16 * fall * Math.max(0, -cos(a)) ** 3 +
              0.008 * sin(6 * a) * fall,
            cos(a) * r * 0.92 +
              0.053 * front +
              0.011 * fall +
              0.03 * sin(fall * PI) * front +
              0.044 * Math.max(0, -cos(a)) ** 3 * fall,
          ],
          c,
          0.86 + 0.14 * cos(12 * a),
        ];
      }),
      cloth,
    );
    jewel(item, [0, -0.157, 0.298], 0.045, dye);
    // The insignia is also visible from the follow camera.
    item.add(new T.TorusGeometry(0.043, 0.005, 6, 24), metal, [0, -0.156, -0.186], [-0.58, 0, 0]);
    item.add(
      new T.OctahedronGeometry(0.031).scale(0.75, 1.3, 0.55),
      dye.stone,
      [0, -0.156, -0.189],
      [-0.58, 0, 0],
    );
  }
  for (const s of sides) {
    if (!light)
      for (let i = 0; i < 8; i++) {
        const a = (i + 1) * 0.113;
        item.add(new T.OctahedronGeometry(i % 3 ? 0.007 : 0.012), metal, [
          s * sin(a) * 0.244 * wide,
          -0.064 - 0.154 * cos(a) ** 4,
          cos(a) * 0.285 + 0.011,
        ]);
      }
    if (style === 'bone') {
      for (let i = 0; i < 4; i++) {
        const x = 0.041 + i * 0.032;
        item.add(
          new T.OctahedronGeometry(1).scale(0.014, 0.057 - i * 0.006, 0.014),
          metal,
          [s * x, -0.145 + i * 0.021, 0.291 - i * 0.013],
          [0.42, s * 0.31, -s * 0.25],
        );
      }
    }
    if (style === 'astral') {
      item.add(new T.TorusGeometry(0.054, 0.008, 6, 20), metal, [s * 0.254, -0.043, 0.119], [0, s * 0.9, 0]);
      jewel(item, [s * 0.258, -0.042, 0.131], 0.033, dye);
    }
    if (style === 'bone' && s === 1) {
      const x = (female ? 0.19 : 0.252) * s;
      for (let i = 0; i < 3; i++) {
        const radius = (female ? 0.126 : 0.148) - i * 0.013;
        const plate = surface(16, 5, (u, j) => {
          const a = u * PI * 2;
          const t = [0, 0.58, 0.95, 1, 1.08][j];
          return [
            [
              x + s * i * 0.026 + radius * t * sin(a),
              0.071 - i * 0.052 - t * t * (0.085 + 0.036 * cos(a) ** 4),
              radius * t * cos(a) - 0.012,
            ],
            j === 3 ? metal : j === 4 ? lining : cloth,
            0.84 + 0.16 * cos(a * 8),
          ];
        });
        item.add(plate, cloth);
      }
      for (let i = 0; i < 3; i++) {
        const z = (i - 1) * 0.075;
        item.branch(
          [
            [x, -0.04, z],
            [x + s * 0.06, 0.04, z],
            [x + s * (i === 1 ? 0.138 : 0.105), i === 1 ? 0.182 : 0.09, z - 0.061],
          ],
          0.046,
          metal,
        );
      }
      jewel(item, [x, -0.051, 0.145], 0.032, dye);
    }
  }
  return item.finish('Gorjal', true)!;
}

// Separate panels can follow opposite thighs in a stride without stretching across the knees.
function buildCoat(style: Regalia, female: boolean, short: boolean) {
  const { cloth, lining, metal } = dyes[style];
  const armored = isRelic(style);
  const item = new Ornament();
  for (const s of sides) {
    const rows = [0, 0.02, 0.09, 0.17, 0.27, 0.42, 0.57, 0.73, 0.83, 0.89, 0.905, 0.92, 0.96, 0.975, 1];
    item.add(
      surface(40, rows.length, (u, j) => {
        const t = rows[j],
          a = 0.055 + t * 0.48 + u * (PI - 0.055 - t * 0.5);
        if (short) {
          const angle = 0.008 + t * 0.14 + u * (PI - 0.008 - t * 0.14);
          const pleat = cos(10 * angle + 0.5 * t);
          const cascade = style === 'crimson' ? 0.16 : 0.045;
          const drop = 0.27 + cascade * u + 0.026 * sin(5 * PI * u);
          const flare = T.MathUtils.smoothstep(t * drop, -0.014, 0.128);
          const radius = 0.208 + 0.105 * flare + t * (0.036 + 0.012 * pleat);
          const maxBack = Math.max(0, -cos(angle));
          const edge = u < 0.045 || j === 10 || j === 13;
          const color = edge ? metal : j === 14 || j === 11 || u < 0.08 ? lining : cloth;
          return [
            [
              s * radius * sin(angle),
              1.052 - t * drop,
              radius * 0.76 * cos(angle) - 0.036 - t * 0.024 - 0.031 * maxBack,
            ],
            color,
            0.84 + 0.16 * pleat,
          ];
        }
        const depth =
          style === 'obsidian'
            ? 0.44 - 0.15 * cos(u * PI) + 0.077 * sin(7 * PI * u)
            : style === 'bone'
              ? 0.61 - 0.19 * cos(u * PI) + 0.088 * sin(9 * PI * u)
              : 0.58 - 0.22 * cos(u * PI) + 0.058 * sin(5 * PI * u);
        const fold = cos(u * PI * 12 + 0.4 * t);
        const waist = female ? 0.11 : 0.133;
        const r =
          waist +
          T.MathUtils.smoothstep(t, 0, 0.25) * (0.245 - waist) +
          t * 0.113 +
          0.012 * fold * Math.min(1, t * 7);
        const border = u < 0.04 || u > 0.96 || j === 10 || j === 13;
        const c = border ? metal : j === 14 || j === 11 || j === 9 || u < 0.09 || u > 0.9 ? lining : cloth;
        return [
          [
            s * r * sin(a),
            1.136 - t * depth * (armored ? 0.83 : 1.13),
            cos(a) * r * 0.91 - 0.017 - t * 0.048,
          ],
          c,
          0.85 + 0.15 * fold - (j === 0 ? 0.32 : 0),
        ];
      }),
      cloth,
    );
  }
  if (!short && (style === 'astral' || style === 'bone')) {
    // Embroidered tabard. The centre strip shares both thigh weights.
    const rows = [0, 0.11, 0.21, 0.36, 0.52, 0.68, 0.74, 0.77, 0.83, 0.88, 0.92, 0.94, 1];
    item.add(
      surface(16, rows.length, (u, j) => {
        const t = rows[j],
          x = u * 2 - 1;
        const width = 0.074 + 0.043 * sin(t * PI);
        const hem = t * 0.58 - Math.abs(x) * 0.095 * t ** 3;
        const edge = Math.abs(x);
        const stripe = edge > 0.8 || j === 11 || (j === 7 && edge < 0.75);
        const rune = (j === 6 && edge < 0.2) || (j === 8 && edge < 0.31) || (j === 9 && edge < 0.2);
        return [
          [x * width, 1.086 - hem, 0.154 + 0.065 * sin(t * PI * 0.84) + 0.032 * t - 0.019 * x * x],
          stripe ? metal : rune ? dyes[style].stone : edge > 0.7 || t > 0.67 ? lining : cloth,
          0.88 + 0.12 * cos(x * PI * 2),
        ];
      }),
      cloth,
    );
  }
  // Sash sits over the top seam, with a fastener at the front.
  item.add(
    surface(36, 6, (u, j) => {
      const a = u * PI * 2;
      const r = (short ? 0.184 : female ? 0.165 : 0.187) + [0, 0.007, 0.006, 0.019, 0.023, 0.018][j];
      return [
        [
          r * sin(a),
          (short ? 1.084 : 1.15) - [0, 0.005, 0.011, 0.052, 0.059, 0.066][j] - 0.025 * cos(a) ** 4,
          r * 0.88 * cos(a) - 0.015,
        ],
        j === 1 || j === 4 ? metal : lining,
        0.87 + 0.13 * cos(8 * a),
      ];
    }),
    lining,
  );
  jewel(item, [0, short ? 1.026 : 1.092, female && !short ? 0.153 : 0.17], 0.042, dyes[style]);
  return item.finish('Abas', !armored)!;
}

function drape(legs: T.SkinnedMesh, part: 'Abas' | 'Capa', style: Regalia, female: boolean, short = false) {
  const index = legs.skeleton.bones.map((b) => b.name);
  const pelvis = index.indexOf('pelvis'),
    left = index.indexOf('thigh_l'),
    right = index.indexOf('thigh_r'),
    chest = index.indexOf('spine_03');
  if (Math.min(pelvis, left, right) < 0) return;
  const key = [part, style, female, short, pelvis, left, right, chest].join('/');
  let mesh = templates.get(key);
  if (!mesh) {
    if (part === 'Capa') {
      const item = new Ornament();
      addCape(item, style, female);
      mesh = item.finish(part, true)!;
    } else {
      mesh = !short && isRelic(style) ? makeFauld(style, female) : buildCoat(style, female, short);
    }
    const geometry = mesh.geometry,
      p = geometry.attributes.position;
    const joints = [],
      weights = [];
    for (let i = 0; i < p.count; i++) {
      const weight = (1 - T.MathUtils.smoothstep(p.getY(i), 0.65, 1.02)) * (p.getZ(i) < 0 ? 0.58 : 0.94);
      const balance = T.MathUtils.smoothstep(p.getX(i), -0.105, 0.105);
      const spine = chest >= 0 ? T.MathUtils.smoothstep(p.getY(i), 1.12, 1.41) : 0;
      joints.push(pelvis, left, right, Math.max(0, chest));
      weights.push(1 - weight - spine, weight * balance, weight * (1 - balance), spine);
    }
    geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
    geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
    templates.set(key, mesh);
  }
  const panels = new T.SkinnedMesh(mesh.geometry, mesh.material);
  panels.name = part;
  panels.frustumCulled = false;
  panels.castShadow = false;
  panels.receiveShadow = true;
  panels.bind(legs.skeleton, legs.bindMatrix);
  legs.parent?.add(panels);
}

// Taper the ranger trousers around each leg, keeping the waistband and boot seams.
const trouserFits = new WeakMap<T.BufferGeometry, T.BufferGeometry>();
const plateFits = new WeakMap<T.BufferGeometry, T.BufferGeometry>();
function taperLegs(mesh: T.SkinnedMesh, underPlate: boolean) {
  const tailored = underPlate ? plateFits : trouserFits;
  const source = mesh.geometry;
  let fit = tailored.get(source);
  if (!fit) {
    fit = source.clone();
    const p = fit.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      if (mesh.name === 'Part_Boots') {
        const t = T.MathUtils.smoothstep(y, 0.1, 0.19);
        p.setXYZ(
          i,
          T.MathUtils.lerp(x, Math.sign(x) * 0.1, 0.31 * t),
          y,
          T.MathUtils.lerp(z, -0.073, 0.37 * t),
        );
        continue;
      }
      const hip = underPlate ? T.MathUtils.smoothstep(y, 0.7, 0.95) : 0;
      const amount = T.MathUtils.smoothstep(y, 0.4, 0.51) * (1 - T.MathUtils.smoothstep(y, 0.55, 0.98));
      const center = Math.sign(x) * 0.104;
      p.setXYZ(
        i,
        T.MathUtils.lerp(x, center, 0.42 * amount + 0.28 * hip),
        y,
        T.MathUtils.lerp(z, -0.041, 0.46 * amount + 0.31 * hip),
      );
    }
    fit.computeBoundingBox();
    fit.computeBoundingSphere();
    tailored.set(source, fit);
  }
  mesh.geometry = fit;
  mesh.boundingBox = mesh.boundingSphere = null;
}

const templates = new Map<string, T.Mesh>();
export function attachRegalia(root: T.Object3D, bones: Map<string, T.Bone>, config: ModularEquipmentConfig) {
  const style = config.regalia,
    head = config.hood ? undefined : config.adornment;
  const female = !!config.race?.endsWith('_female');
  function mount(key: string, build: () => T.Mesh, anchor: string, parent: string, flexible = false) {
    const ref = bones.get(anchor),
      pivot = bones.get(parent);
    if (!ref || !pivot) return;
    const torso = flexible && root.getObjectByName('Base_Torso');
    const skeleton = torso instanceof T.SkinnedMesh ? torso.skeleton : undefined;
    const chest = skeleton?.bones.indexOf(pivot) ?? -1;
    const plate = flexible && isRelic(style);
    const secondary = plate
      ? (skeleton?.bones.findIndex((b) => b.name === 'pelvis') ?? -1)
      : (skeleton?.bones.indexOf(ref) ?? -1);
    const skin = chest >= 0 && secondary >= 0;
    if (skin) key += '/' + chest + '/' + secondary;
    if (!templates.has(key)) {
      const template = build();
      if (skin) {
        // As placas inferiores encaixam na cintura. A gola de tecido
        // acompanha a nuca, mantendo os ombros presos ao peito.
        const p = template.geometry.attributes.position;
        const joints = [],
          weights = [];
        for (let i = 0; i < p.count; i++) {
          const w = plate
            ? 1 - T.MathUtils.smoothstep(p.getY(i), -0.38, -0.24)
            : T.MathUtils.smoothstep(p.getY(i), -0.035, 0.095);
          joints.push(chest, secondary, 0, 0);
          weights.push(1 - w, w, 0, 0);
        }
        template.geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
        template.geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
      }
      templates.set(key, template);
    }
    const template = templates.get(key)!;
    const piece = skin ? new T.SkinnedMesh(template.geometry, template.material) : template.clone();
    piece.name = template.name;
    piece.castShadow = false;
    piece.receiveShadow = true;
    piece.frustumCulled = false;
    if (!Array.isArray(piece.material)) piece.material.userData.__heroOrnament = true;
    ref.getWorldPosition(piece.position);
    pivot.attach(piece);
    if (piece instanceof T.SkinnedMesh && skeleton) {
      piece.bind(skeleton, piece.matrixWorld);
    }
  }
  if (head === 'astral' || head === 'crimson') mount(head, () => hat(head), 'Head', 'Head');
  if (closedHelm(head)) {
    root.traverse((o) => {
      if (o instanceof T.Mesh && /^(Base_Head|Eyes|Eyebrows)|hair|beard|horn/i.test(o.name))
        o.visible = false;
    });
    mount(head, () => (isRelic(head) ? makeVisor(head) : helm(head)), 'Head', 'Head');
  }
  const legs = root.getObjectByName('Base_Legs');
  const cape = capeOf(config);
  if (cape !== 'none' && legs instanceof T.SkinnedMesh) drape(legs, 'Capa', cape, female);
  const short = female && config.legs === 'short';
  const panels = short ? (config.skirt ?? style) : style;
  if (panels && panels !== 'none' && Object.hasOwn(dyes, panels) && legs instanceof T.SkinnedMesh) {
    drape(legs, 'Abas', panels, female, short);
  }
  if (!style || !Object.hasOwn(dyes, style)) {
    if (female && config.torso === 'short' && !config.scarfTint) {
      mount(
        'pendant',
        () => {
          const item = new Ornament();
          item.add(new T.TorusGeometry(0.066, 0.005, 6, 32), 0xe8b262, [0, 0.015, 0], [PI / 2, 0, 0]);
          jewel(item, [0, -0.004, 0.082], 0.025, { ...dyes.astral, stone: 0x27d7b2 });
          return item.finish('Pingente', false)!;
        },
        'neck_01',
        'spine_03',
      );
    }
    if (short && (!panels || panels === 'none') && !config.belts) {
      mount(
        'belt',
        () => {
          const item = new Ornament();
          const gold = 0xe4a650;
          for (const s of sides) {
            item.branch(
              [
                [0, 0.096, 0.143],
                [s * 0.134, 0.066, 0.117],
                [s * 0.19, 0.114, 0.045],
              ],
              0.007,
              gold,
            );
            for (let i = 1; i <= 6; i++) {
              const a = i * 0.214;
              item.add(new T.OctahedronGeometry(i === 4 ? 0.018 : 0.009), gold, [
                s * 0.199 * sin(a),
                0.069 - 0.04 * sin(2 * a),
                0.155 * cos(a),
              ]);
            }
          }
          item.add(new T.TorusGeometry(0.032, 0.006, 6, 24), gold, [0, 0.098, 0.15]);
          jewel(item, [0, 0.098, 0.15], 0.023, { ...dyes.astral, stone: 0x36d8bd });
          return item.finish('Corrente', false)!;
        },
        'pelvis',
        'pelvis',
      );
    }
    return;
  }
  const light = female && config.torso === 'short';
  mount(
    style + female + light,
    () => (isRelic(style) ? makeCuirass(style, female, light) : mantle(style, female, light)),
    'neck_01',
    'spine_03',
    !light,
  );
  if (isRelic(style)) {
    for (const side of sides) {
      const arm = 'upperarm_' + (side > 0 ? 'l' : 'r');
      mount('spauld/' + style + female + side, () => makeSpaulder(style, female, side), arm, arm);
      const protect = (part: 'calf' | 'thigh' | 'lowerarm') => {
        const bone = part + (side > 0 ? '_l' : '_r');
        mount(part + style + female + side, () => makeLimb(style, female, side, part), bone, bone);
      };
      if (!light && config.bracers && style !== 'obsidian') protect('lowerarm');
      if (!short && config.kneepads && style !== 'obsidian') {
        protect('calf');
        if (style !== 'skull') protect('thigh');
      }
    }
    if (!short && config.kneepads && style !== 'obsidian') {
      const boots = root.getObjectByName('Part_Boots');
      if (boots instanceof T.SkinnedMesh) taperLegs(boots, true);
    }
    if (!light) {
      // A couraça fechada já cobre a túnica e o cinturão do kit de couro.
      for (const name of ['Part_Body', 'Part_Belts']) {
        const inner = root.getObjectByName(name);
        if (inner) inner.visible = false;
      }
    }
  }
  const pants = root.getObjectByName('Part_Legs');
  if (config.legs === 'ranger' && pants instanceof T.SkinnedMesh) taperLegs(pants, isRelic(style));
}
