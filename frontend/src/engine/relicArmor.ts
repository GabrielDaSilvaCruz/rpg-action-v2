import * as T from 'three';
import { capes as relicDyes } from './capeCatalog';
import type { Regalia, RelicStyle } from '../types/vtt';
import { Ornament } from './heroOrnaments';
import { surface } from './ornamentSurface';

const { cos, sin, PI, abs } = Math;
const sides = [-1, 1];
const steel = { sun: 0x94999c, skull: 0x78818a, frost: 0xa2adb7, eclipse: 0x505962, obsidian: 0x82888d };
const brass = 0xc49854,
  leather = 0x563423,
  seam = 0x21232a,
  slit = 0x08090b;
const rim = (style: RelicStyle) => (style === 'sun' || style === 'eclipse' ? brass : 0xb3b7b6);
type Point = [number, number, number];
const mm = (x: number, y: number, z: number): Point => [x / 1000, y / 1000, z / 1000];

// The game uses direct lights, often without a reflection probe. Give polished
// edges a broad sky reflection that follows the normal as the knight turns.
function plate(item: Ornament, name: string) {
  const mesh = item.finish(name, false)!;
  mesh.material.metalness = 0.59;
  mesh.material.roughness = 0.39;
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 platePosition;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nplatePosition=position;',
      );
    shader.fragmentShader =
      'varying vec3 platePosition;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      vec3 reflection = reflect(-normalize(vViewPosition),normal);
      float sky = smoothstep(-.18,.25,reflection.y);
      float glint = pow(max(0.,dot(reflection,normalize(vec3(-.58,.34,.74)))),12.);
      float polish = smoothstep(.012,.18,diffuseColor.g);
      outgoingLight += diffuseColor.rgb * polish * (vec3(.21,.26,.32)*sky + .75*glint);
      float streaks = sin(platePosition.y*785. + 1.5*sin(platePosition.x*136.) + platePosition.z*49.);
      float grain = fract(sin(dot(platePosition,vec3(47.1,15.86,78.46)))*921.5);
      outgoingLight *= .93+.11*grain+.036*streaks;
      #include <opaque_fragment>`,
      );
  };
  return mesh;
}

function stud(item: Ornament, p: Point, size = 4, color = brass) {
  item.add(new T.IcosahedronGeometry(size / 1000), color, p);
}

// Sections run down the helmet from crown to neck. Front is +Z. A recessed
// ocular slit separates the two rolled lips of the visor.
export function makeVisor(style: RelicStyle) {
  const item = new Ornament(),
    metal = steel[style],
    trim = rim(style);
  const great = style === 'sun',
    pointed = style === 'skull',
    sallet = style === 'frost';
  const profile = great
    ? [
        [0, 251, 0],
        [100, 251, 118],
        [106, 246, 124],
        [109, 237, 127],
        [120, 152, 143],
        [121, 143, 144],
        [122, 136, 145],
        [120, 109, 144],
        [117, 98, 142],
        [112, 2, 134],
        [111, -13, 133],
        [106, -17, 129],
      ]
    : [
        [0, pointed ? 311 : 270, 0],
        [43, pointed ? 272 : 264, 53],
        [82, pointed ? 225 : 242, 98],
        [108, 201, 126],
        [120, 163, 140],
        [121, 144, 145],
        [117, 133, 139],
        [114, 112, 136],
        [112, 92, 134],
        [104, 40, 122],
        [96, 4, 116],
        [85, -15, 105],
      ];
  item.add(
    surface(56, profile.length, (u, j) => {
      const [w, y, d] = profile[j],
        a = u * 2 * PI,
        f = cos(a);
      const tail = sallet ? Math.max(0, -f) ** 2 * T.MathUtils.smoothstep(j, 2, 9) : 0;
      const band = great && (j === 2 || j === 10);
      return [
        mm(w * sin(a), y + tail * 57, d * f - tail * 88 - (pointed ? 32 : 12) * Math.max(0, 1 - j / 4)),
        j >= 6 && j <= 7 && f > 0.42 ? slit : band ? trim : metal,
        j === 11 ? 0.35 : 0.95,
      ];
    }),
    metal,
  );
  if (sallet || pointed) {
    // The tail projects over a separate nape guard, visible in shoulder view.
    const neck = [
      [104, 92, 123],
      [103, 60, 121],
      [97, 26, 112],
      [99, -16, 111],
      [101, -25, 113],
    ];
    item.add(
      surface(36, neck.length, (u, j) => {
        const a = PI + (u - 0.5) * 3.8,
          [w, y, d] = neck[j];
        return [mm(w * sin(a), y, d * cos(a)), j === 4 ? trim : metal, 0.67];
      }),
      metal,
    );
  }
  // Visor nose and cheek plates use the same profile as the breathing holes.
  const beak = pointed ? 104 : great ? 15 : sallet ? 20 : 46;
  const courses = [
    [157, 151, 9],
    [141, 157, 14],
    [133, 157, 14],
    [130, 149, 10],
    [115, 148, 10],
    [111, 157, 11],
    [104, 160, 17],
    [pointed ? 66 : 80, 157, beak],
    [great ? 12 : 8, 142, great ? 14 : 31],
    [great ? -14 : -20, 137, 18],
    [great ? -20 : -25, 135, 12],
  ];
  const face = (a: number, j: number): Point => {
    const [y, d, peak] = courses[j],
      f = cos(a);
    const lower = ((sallet ? 54 : 23) * Math.max(0, j - 7)) / 3;
    const chin = sallet && j === 7 ? -6 : 0;
    return mm(
      (j < 8 ? 125 : 118) * sin(a),
      y + (1 - f) * lower,
      f * (d + chin) + peak * (1 - abs(sin(a))) ** 1.6,
    );
  };
  item.add(
    surface(48, courses.length, (u, j) => {
      const a = (u - 0.5) * (great ? 2.08 : 2.88);
      const open = j === 3 || j === 4;
      const color =
        great && abs(a) < 0.075
          ? brass
          : open && abs(a) < 0.96
            ? slit
            : j === 2 || j === 9
              ? trim
              : sallet && j === 7
                ? seam
                : metal;
      return [face(a, j), color, j === 10 ? 0.4 : 1];
    }),
    metal,
  );
  if (great) {
    // Brass nasal bar and brow strap follow the cylindrical shell.
    item.add(
      surface(48, 3, (u, j) => {
        const a = (u - 0.5) * 2.22;
        return [mm(128 * sin(a), 145 + j * 5, 159 * cos(a) + 13 * (1 - abs(sin(a))) ** 1.6), brass, 1];
      }),
      brass,
    );
    item.add(new T.BoxGeometry(0.017, 0.111, 0.009), brass, mm(0, 199, 143), [-0.3, 0, 0]);
  }
  for (const s of sides) {
    if (!great) {
      item.add(new T.CylinderGeometry(0.024, 0.024, 0.012, 20), seam, mm(s * 121, 139, 21), [0, 0, PI / 2]);
      item.add(new T.CylinderGeometry(0.016, 0.016, 0.015, 12), trim, mm(s * 125, 139, 21), [0, 0, PI / 2]);
    }
    for (let i = 0; i < 5; i++) {
      const a = s * (0.18 + i * 0.154);
      if (!sallet)
        for (const t of [0.18, 0.45, 0.72]) {
          const top = face(a, 7),
            bottom = face(a, 8);
          const p = top.map((n, k) => T.MathUtils.lerp(n, bottom[k], t)) as Point;
          item.add(new T.SphereGeometry(0.005, 8, 5).scale(1, great ? 1.35 : 1, 1), slit, p);
        }
      if (i % 2 === 0) stud(item, face(a, 1), 3.5, trim);
      if (great) stud(item, face(a, 9), 3.5, brass);
    }
  }
  return plate(item, 'Elmo');
}

// Breastplate, backplate and gorget share the upper spine. The fluted ridges
// follow the curvature of the breast rather than floating over the surface.
export function makeCuirass(style: RelicStyle, female: boolean, light: boolean) {
  const item = new Ornament(),
    metal = steel[style],
    trim = rim(style);
  const brig = style === 'obsidian',
    fluted = style === 'frost';
  const w = female ? 0.84 : 1,
    h = female ? 0.94 : 1;
  const coat = brig ? 0x772e23 : metal;
  const rows = [
    [76, 75, 65, 68, seam],
    [98, 67, 95, 88, trim],
    [99, 60, 96, 89, metal],
    [103, 21, 102, 98, metal],
    [117, 11, 121, 107, seam],
    [123, 10, 132, 115, trim],
    [159, -5, 152, 135, metal],
    [183, -21, 171, 152, metal],
    [186, -28, 173, 155, seam],
    [190, -33, 175, 153, trim],
    [192, -39, 177, 151, coat],
    [204, -98, 207, 167, coat],
    [215, -160, 234, 171, coat],
    [205, -211, 227, 163, coat],
    [189, -250, 203, 151, coat],
    [172, -286, 175, 133, coat],
    [170, -291, 173, 132, seam],
    [175, -294, 181, 137, trim],
    [174, -301, 177, 134, coat],
    [155, -358, 162, 119, coat],
    [161, -380, 165, 126, coat],
    [161, -385, 165, 126, seam],
    [169, -390, 173, 135, metal],
    [181, -421, 180, 152, metal],
    [180, -426, 180, 152, trim],
  ];
  const point = (a: number, j: number): Point => {
    const [x, y, front, back] = rows[j],
      f = cos(a),
      s = sin(a);
    const chest = j >= 9 && j <= 18;
    const fold = fluted && chest ? 10 * Math.cos(24 * a) * Math.max(0, f) ** 2 : 0;
    const ridge = chest && !brig ? 13 * Math.max(0, 1 - abs(s) * 6) : 0;
    const drop = (j >= 5 && j <= 10 ? (j - 5) * 9 : 0) * Math.max(0, f) ** 2;
    const tip = j >= 14 && j <= 18 ? [0, 24, 43, 43, 43][j - 14] * Math.max(0, f) ** 5 : 0;
    return mm(
      x * s * (j < 6 ? 1 : w),
      y * h - drop - tip,
      (f >= 0 ? front : back) * f * (female && j > 9 ? 0.96 : 1) + fold + ridge,
    );
  };
  item.add(
    surface(72, light ? 9 : rows.length, (u, j) => {
      const a = 2 * PI * u;
      return [point(a, j), rows[j][4], j === 4 || j === 8 || j === 16 ? 0.48 : 0.95];
    }),
    metal,
  );
  for (const s of sides) {
    for (const a of [0.22, 0.62, 1.05, 1.55, 2.1, 2.7]) {
      stud(item, point(s * a, 7), 4, trim);
      if (!light) stud(item, point(s * a, 18), 4, trim);
    }
    if (!light && brig) {
      for (const j of [10, 11, 12, 13, 14, 15, 19])
        for (let i = 0; i < 10; i++) stud(item, point(s * (0.08 + i * 0.31 + (j % 2) * 0.08), j), 4.2);
    }
  }
  return plate(item, 'Gorjal');
}

// Articulated shoulder lames in the arm's horizontal bind pose. The overlapping
// plates rotate as a unit with the upper arm.
export function makeSpaulder(style: RelicStyle, female: boolean, side: number) {
  const item = new Ornament(),
    metal = steel[style],
    trim = rim(style);
  const scale = (female ? 0.78 : 1) * (style === 'obsidian' ? 0.86 : 1);
  const layers = style === 'frost' ? 4 : style === 'obsidian' ? 2 : 3;
  for (let i = 0; i < layers; i++) {
    const edge = 84 + 43 * i,
      radius = 136 - i * 9;
    const rows =
      i === 0
        ? [
            [-92, 78],
            [-66, 109],
            [-25, 132],
            [25, 141],
            [edge - 9, radius],
            [edge - 3, radius + 2],
            [edge, radius],
            [edge + 2, radius - 9],
          ]
        : [
            [edge - 55, radius - 6],
            [edge - 24, radius],
            [edge - 8, radius],
            [edge - 3, radius + 2],
            [edge, radius],
            [edge + 2, radius - 9],
          ];
    const point = (a: number, j: number): Point => {
      const [x, r] = rows[j],
        f = cos(a);
      return mm(side * x * scale, scale * r * f, scale * r * sin(a));
    };
    item.add(
      surface(28, rows.length, (u, j) => {
        const a = (u - 0.5) * 4.08;
        return [
          point(a, j),
          j === rows.length - 1 ? seam : j === rows.length - 3 ? trim : metal,
          j === 0 ? 0.47 : 1,
        ];
      }),
      metal,
    );
    for (const s of sides) stud(item, point(s * 1.35, rows.length - 4), 5);
  }
  return plate(item, side > 0 ? 'Ombreira esquerda' : 'Ombreira direita');
}

// Overlapping waist lames and two separate tassets follow the pelvis and
// thighs through the same skin weights as the other modular garments.
export function makeFauld(style: RelicStyle, female: boolean) {
  const item = new Ornament(),
    metal = steel[style],
    trim = rim(style),
    brig = style === 'obsidian';
  const w = female ? 0.92 : 1;
  for (let i = 0; i < 3; i++) {
    const rows = [
      [0, 0],
      [32, 13],
      [48, 19],
      [52, 20],
      [56, 17],
      [58, 10],
    ];
    item.add(
      surface(48, rows.length, (u, j) => {
        const a = 2 * PI * u,
          r = 167 + 18 * i + rows[j][1],
          f = cos(a);
        return [
          mm(sin(a) * r * w, 1155 - 43 * i - rows[j][0], f * (r - 15) - 11),
          j === 5 ? seam : j === 3 ? trim : brig ? 0x6f3025 : metal,
          j === 0 ? 0.6 : 1,
        ];
      }),
      metal,
    );
  }
  item.add(
    surface(48, 6, (u, j) => {
      const a = u * 2 * PI,
        r = [180, 184, 184, 195, 195, 191][j];
      return [
        mm(w * r * sin(a), 1143 - [0, 3, 7, 37, 41, 44][j], (r - 11) * cos(a) - 12),
        j === 0 || j === 5 ? seam : leather,
        1,
      ];
    }),
    leather,
  );
  for (const s of sides) {
    item.add(new T.BoxGeometry(0.008, 0.049, 0.009), brass, mm(s * 32, 1120, 171));
    item.add(new T.BoxGeometry(0.07, 0.007, 0.009), brass, mm(0, 1120 + s * 22, 171));
    for (const a of [0.31, 0.55, 0.79, 1.04, 1.3, 1.56, 2.33, 2.6])
      stud(item, mm(s * 192 * w * sin(a), 1120, 181 * cos(a) - 12));
    const count = brig ? 2 : style === 'frost' ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const point = (u: number, j: number): Point => {
        const t = [0, 0.34, 0.87, 0.94, 1, 1][j],
          a = 0.055 + u * 1.32 + i * 0.028;
        const r = 219 + 7 * i + 9 * t - (j === 5 ? 8 : 0);
        return mm(
          s * sin(a) * r,
          1047 - i * 49 - t * 68 + 25 * (2 * u - 1) ** 4,
          cos(a) * (r - 22) - 10 - i * 11,
        );
      };
      item.add(
        surface(18, 6, (u, j) => [point(u, j), j === 5 ? seam : j === 3 ? trim : metal, j === 0 ? 0.54 : 1]),
        metal,
      );
      for (const u of [0.09, 0.91]) stud(item, point(u, 2), 4);
    }
  }
  return plate(item, 'Abas');
}
export function addCape(item: Ornament, style: Regalia, female: boolean) {
  const { cloth, lining, metal, stone } = relicDyes[style];
  const { length } = relicDyes[style];
  const point = (x: number, t: number, offset = 0): [number, number, number] => {
    const a = Math.abs(x),
      fold = cos(x * PI * 5 + 0.36 * sin(t * 6));
    const hem =
      style === 'skull' || style === 'bone'
        ? 0.071 * cos(6 * PI * x)
        : style === 'eclipse' || style === 'crimson'
          ? 0.14 * (1 - a) ** 2
          : style === 'astral'
            ? 0.22 * a
            : 0.077 * a;
    // O afastamento depende da altura das ancas, mesmo em capas curtas.
    const drop = t * (length - hem * t ** 3);
    const clearance = 0.075 * T.MathUtils.smoothstep(drop, 0.14, 0.49);
    return [
      x * ((female ? 0.182 : 0.223) + t * 0.12),
      (female ? 1.464 : 1.498) - drop,
      -0.17 - 0.21 * drop - clearance - 0.025 * t * t + 0.012 * fold + 0.036 * a * a - offset,
    ];
  };
  item.add(
    surface(32, 25, (u, j) => {
      const x = u * 2 - 1,
        t = j / 24;
      const border = Math.abs(x) > 0.93 || t > 0.94;
      return [
        point(x, t),
        border ? metal : Math.abs(x) > 0.8 || t > 0.88 ? lining : cloth,
        0.8 + 0.2 * cos(x * PI * 5 + 0.36 * sin(t * 6)),
      ];
    }),
    cloth,
  );
  // Separate ribbons follow the folds so the crest stays sharp in close-up.
  for (const s of sides) {
    for (const [span, h, thickness] of [
      [0.74, 0.38, 0.046],
      [0.45, 0.235, 0.024],
      [0.19, 0.118, 0.07],
    ]) {
      item.add(
        surface(32, 2, (u, j) => {
          const x = s * (1 - Math.abs(2 * u - 1)) * (span + j * thickness);
          return [
            point(x, 0.51 + (2 * u - 1) * (h + j * thickness * 0.52), 0.005),
            span < 0.2 ? stone : metal,
            0.95,
          ];
        }),
        metal,
      );
    }
    for (let i = 0; i < 3; i++)
      item.add(
        surface(12, 2, (u, j) => {
          const x = s * (0.11 + u * 0.65);
          return [point(x, 0.44 + i * 0.077 - u * 0.15 + j * 0.019, 0.009), metal, 0.91];
        }),
        metal,
      );
  }
}

// The elbow and knee remain open at the back. Each rigid piece rotates with
// one bone, so the rolled edges retain their thickness during a strike.
export function makeLimb(
  style: RelicStyle,
  female: boolean,
  side: number,
  part: 'calf' | 'thigh' | 'lowerarm',
) {
  const item = new Ornament(),
    trim = rim(style),
    metal = steel[style];
  // Axial distance from joint, width, depth, offset along Z, finish.
  const rows =
    part === 'calf'
      ? [
          [69, 71, 91, 0, seam],
          [63, 81, 102, 0, trim],
          [56, 80, 104, 0, metal],
          [27, 88, 114, 0, metal],
          [6, 93, 124, 0, metal],
          [-13, 93, 126, 0, metal],
          [-51, 85, 107, 0, metal],
          [-56, 86, 108, 0, trim],
          [-61, 82, 101, 0, seam],
          [-65, 83, 102, -3, metal],
          [-89, 85, 103, -8, metal],
          [-95, 84, 99, -9, seam],
          [-99, 83, 105, -10, trim],
          [-106, 84, 105, -11, metal],
          [-157, 89, 111, -17, metal],
          [-240, 81, 99, -26, metal],
          [-331, 66, 86, -30, metal],
          [-389, 63, 83, -32, metal],
          [-400, 67, 91, -32, trim],
          [-407, 66, 91, -32, seam],
        ]
      : part === 'thigh'
        ? [
            [-170, 108, 139, 19, seam],
            [-181, 110, 141, 19, trim],
            [-187, 108, 141, 18, metal],
            [-249, 97, 126, 13, metal],
            [-328, 81, 98, 6, metal],
            [-356, 79, 94, 4, metal],
            [-362, 80, 94, 4, trim],
            [-374, 80, 90, 4, seam],
            [-381, 81, 96, 4, metal],
            [-398, 76, 91, 4, metal],
          ]
        : [
            [-46, 82, 86, 0, seam],
            [-38, 95, 98, 0, trim],
            [-29, 96, 99, 0, metal],
            [1, 101, 106, 0, metal],
            [26, 97, 101, 0, metal],
            [42, 88, 94, 0, seam],
            [46, 91, 97, 0, trim],
            [52, 91, 95, 0, metal],
            [112, 83, 88, 0, metal],
            [175, 68, 72, 0, metal],
            [189, 65, 70, 0, seam],
            [195, 78, 84, 0, trim],
            [201, 78, 84, 0, metal],
            [233, 67, 76, 0, metal],
            [239, 68, 75, 0, trim],
            [243, 62, 70, 0, seam],
          ];
  const point = (a: number, j: number): Point => {
    const [d, w, r, z] = rows[j],
      f = cos(a),
      s = sin(a);
    const front = Math.max(f, 0),
      flute = style === 'frost' ? 4 * cos(a * 16) * front : 0;
    const ridge = front ** 8 * (part === 'calf' ? 12 : 6);
    if (part === 'lowerarm') {
      const scale = female ? 0.69 : 1.055;
      return mm(side * d, w * s * scale, (z + r * f + flute + ridge) * scale + 5);
    }
    const calf = part === 'calf';
    const drift = calf ? d * 0.046 : -7;
    const arc = calf && j < 9 ? (j < 4 ? 21 : -10) * front ** 2 : 0;
    return mm(side * (drift + s * w), d + arc, z + r * f + ridge + flute + (female ? -12 : 0));
  };
  item.add(
    surface(36, rows.length, (u, j) => {
      const arc = part === 'thigh' ? 3.68 : part === 'calf' ? (j < 9 ? 3.68 : 4.62) : j < 6 ? 3.86 : 6.283;
      return [point((u - 0.5) * arc, j), rows[j][4], j === 0 ? 0.55 : 1];
    }),
    metal,
  );
  for (const s of sides)
    for (const j of part === 'calf' ? [4, 10, 13, 17] : [2, rows.length - 3])
      stud(item, point(s * 1.28, j), 4.8);
  if (part !== 'lowerarm') {
    const calf = part === 'calf';
    for (const j of calf ? [13, 16] : [3, 5]) {
      const [y, w, r, z] = rows[j];
      item.add(
        surface(24, 4, (u, k) => {
          const a = 1.32 + u * (2 * PI - 2 * 1.32);
          const tuck = T.MathUtils.smoothstep(-cos(a), -0.12, 0.69);
          const radius = w + (k === 0 || k === 3 ? 1 : 5) - tuck * (calf ? 13 : 20);
          return [
            mm(
              side * (radius * sin(a) + (calf ? y * 0.046 : -7)),
              y + [10, 8, -8, -10][k],
              z + cos(a) * (r - 4 - tuck * (calf ? 24 : 42)) + (female ? -12 : 0),
            ),
            k === 0 || k === 3 ? seam : leather,
            1,
          ];
        }),
        leather,
      );
      stud(item, point(1.34, j), 6);
    }
  }
  return plate(item, part === 'calf' ? 'Greva' : part === 'thigh' ? 'Coxote' : 'Braçal');
}

export function finishRelicPart(mesh: T.SkinnedMesh, style: RelicStyle) {
  const mail = mesh.name === 'Part_Arms' || mesh.name === 'Part_Legs';
  const plate = ['Part_Bracer', 'Part_Kneepads', 'Part_Boots'].includes(mesh.name);
  if (!mail && !plate) return;
  for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
    if (!(mat instanceof T.MeshStandardMaterial)) continue;
    const old = mat.onBeforeCompile,
      key = mat.customProgramCacheKey();
    const arm = mesh.name === 'Part_Arms' || mesh.name === 'Part_Bracer';
    mat.onBeforeCompile = (shader, renderer) => {
      old.call(mat, shader, renderer);
      shader.uniforms.relicGold = { value: new T.Color(steel[style]) };
      shader.vertexShader =
        'varying vec3 forge;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n forge=position;');
      shader.fragmentShader =
        'varying vec3 forge; uniform vec3 relicGold;\n' +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `
      vec2 coord=vec2(${arm ? 'forge.y+forge.z*.42,abs(forge.x)' : 'abs(forge.x)+forge.z*.36,forge.y'});
      ${
        mail
          ? `
        vec2 grid=coord*vec2(45.,76.);
        float fade=1.-smoothstep(.28,.94,length(fwidth(grid)));
        grid.x+=.5*mod(floor(grid.y),2.);
        vec2 link=fract(grid)-.5;
        float bevel=1.-smoothstep(.06,.14,abs(length(link)-.36));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.068,.075),.8);
        diffuseColor.rgb+=relicGold*bevel*fade*(.21+.42*link.y);
      `
          : `
        float wave=sin(coord.x*64.+coord.y*15.);
        float seam=abs(fract(coord.y*10.+wave*.08)-.5);
        float line=1.-smoothstep(.025,.055,seam);
        float height=smoothstep(.05,.23,coord.y);
        vec3 steel=relicGold*(.2+.08*wave+.61*line);
        diffuseColor.rgb=mix(diffuseColor.rgb,steel,height*.76);
      `
      }
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor,.37,.64);`,
        );
    };
    mat.customProgramCacheKey = () => key + '-relic-' + mail + '-' + arm;
  }
}
