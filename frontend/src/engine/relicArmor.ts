import * as T from 'three';
import type { RelicStyle } from '../types/vtt';
import { Ornament } from './heroOrnaments';
import { surface, jewel, type Palette } from './ornamentSurface';
import { skullRelief } from './skull';

const { cos, sin, PI } = Math;
export const relicDyes: Record<RelicStyle, Palette> = {
  sun: { cloth: 0x13636c, lining: 0x19293d, metal: 0xffbf49, stone: 0x40ffdd },
  skull: { cloth: 0x593050, lining: 0x24182d, metal: 0xead2a5, stone: 0x40ffb8 },
  frost: { cloth: 0x393c84, lining: 0x1d203e, metal: 0xbdeaff, stone: 0xc297ff },
};
const steel = { sun: 0xbc661d, skull: 0x4d4659, frost: 0x5777a5 };
const sides = [-1, 1];

function skull(item: Ornament, x: number, y: number, z: number, size: number) {
  const face = skullRelief();
  item.add(face.geometry.scale(size, size, size), 0xffffff, [x, y, z]);
  face.material.dispose();
}

export function makeVisor(style: RelicStyle) {
  const item = new Ornament(),
    dye = relicDyes[style],
    { metal, lining, cloth, stone } = dye,
    shell = steel[style];
  // Rolled rim, cheek plates, eye slit, brow and dome.
  const rings = [
    [0.084, -0.031, metal],
    [0.094, -0.019, shell],
    [0.126, 0.065, shell],
    [0.126, 0.075, metal],
    [0.119, 0.079, 0x130f20],
    [0.118, 0.119, 0x130f20],
    [0.14, 0.128, metal],
    [0.137, 0.148, metal],
    [0.131, 0.166, shell],
    [0.121, 0.21, shell],
    [0.091, 0.25, shell],
    [0.042, 0.272, metal],
    [0, 0.277, metal],
  ];
  item.add(
    surface(48, rings.length, (u, j) => {
      const [r, y, c] = rings[j],
        a = u * 2 * PI,
        f = Math.max(0, cos(a));
      const ridge = 0.032 * f ** 12;
      return [
        [r * sin(a), y - (j < 8 ? 0.032 : 0.012) * f ** 7, cos(a) * r * 1.12 + ridge + 0.014 * f],
        c,
        0.88 + 0.12 * cos(12 * a),
      ];
    }),
    metal,
  );
  for (const s of sides) {
    item.branch(
      [
        [s * 0.014, 0.204, 0.142],
        [s * 0.069, 0.198, 0.124],
        [s * 0.102, 0.17, 0.104],
        [s * 0.073, 0.165, 0.147],
      ],
      0.006,
      metal,
    );
    item.add(
      new T.OctahedronGeometry(1).scale(0.042, 0.008, 0.008),
      stone,
      [s * 0.055, 0.078, 0.145],
      [0, s * 0.64, s * 0.28],
    );
    item.branch(
      [
        [0, 0.105, 0.206],
        [s * 0.067, 0.139, 0.15],
        [s * 0.134, 0.173, 0.052],
      ],
      0.014,
      metal,
    );
    if (style === 'sun') {
      for (let i = 0; i < 3; i++)
        item.add(
          new T.OctahedronGeometry(1).scale(0.018, 0.103 - i * 0.011, 0.036),
          i === 1 ? shell : metal,
          [s * (0.13 + i * 0.009), 0.208 - i * 0.036, -0.018],
          [-0.61, 0, -s * 0.37],
        );
      for (let i = 0; i < 3; i++)
        item.add(
          new T.OctahedronGeometry(1).scale(0.004, 0.025, 0.004),
          lining,
          [s * (0.023 + 0.014 * i), 0.021 + i * 0.007, 0.165 - 0.009 * i],
          [0.35, s * 0.58, -s * 0.25],
        );
    } else if (style === 'skull') {
      item.branch(
        [
          [s * 0.081, 0.129, 0],
          [s * 0.161, 0.178, -0.031],
          [s * 0.204, 0.254, -0.089],
          [s * 0.179, 0.343, -0.102],
          [s * 0.148, 0.39, -0.041],
        ],
        0.047,
        metal,
      );
      item.add(new T.TorusGeometry(0.04, 0.008, 5, 16), shell, [s * 0.136, 0.16, -0.02], [0.95, -s * 0.53, 0]);
    } else {
      for (let i = 0; i < 4; i++)
        item.add(
          new T.OctahedronGeometry(1).scale(0.031, 0.15 - i * 0.019, 0.03),
          i % 2 ? metal : 0x6c94cf,
          [s * (0.043 + i * 0.034), 0.228 - i * 0.011, 0.107 - i * 0.043],
          [-0.36, 0, -s * (0.14 + 0.19 * i)],
        );
    }
  }
  if (style === 'skull') skull(item, 0, 0.037, 0.181, 0.212);
  else item.add(new T.OctahedronGeometry(1).scale(0.019, 0.113, 0.016), metal, [0, 0.067, 0.188], [0.12, 0, 0]);
  if (style === 'sun') {
    item.add(new T.TorusGeometry(0.109, 0.011, 7, 32, PI).rotateY(PI / 2), metal, [0, 0.185, -0.015]);
    for (let i = 0; i < 9; i++) {
      const t = i * 0.3;
      item.add(
        new T.OctahedronGeometry(1).scale(0.021, 0.077, 0.032),
        i % 2 ? cloth : 0x26a498,
        [0, 0.204 + 0.121 * cos(t), -0.017 - 0.131 * sin(t)],
        [-t, 0, 0],
      );
    }
  }
  jewel(item, [0, 0.171, 0.18], 0.037, dye);
  return item.finish('Elmo', false)!;
}

export function makeCuirass(style: RelicStyle, female: boolean, light: boolean) {
  const item = new Ornament(),
    dye = relicDyes[style],
    { metal, lining, cloth } = dye,
    shell = steel[style];
  const w = female ? 0.84 : 1;
  const rows = [
    [0.09, 0.043, lining],
    [0.106, 0.037, metal],
    [0.109, 0.022, shell],
    [0.134, 0.003, shell],
    [0.164, -0.014, metal],
    [0.198, -0.029, cloth],
    [0.218, -0.034, lining],
    [0.223, -0.044, metal],
    [0.23, -0.053, shell],
    [0.229, -0.069, metal],
    [0.227, -0.078, lining],
  ];
  item.add(
    surface(48, rows.length, (u, j) => {
      const [r, y, c] = rows[j],
        a = 2 * PI * u,
        f = Math.max(0, cos(a)),
        fall = j / (rows.length - 1);
      const drop = light ? 0.05 : 0.161;
      return [
        [
          r * sin(a) * w,
          y - drop * fall * f ** 3 - 0.057 * fall * Math.max(0, -cos(a)),
          r * cos(a) * 0.94 + 0.047 * f + 0.016 * fall,
        ],
        c,
        0.89 + 0.11 * cos(16 * a),
      ];
    }),
    shell,
  );
  const medallionY = light ? -0.105 : -0.168;
  if (style === 'skull') skull(item, 0, medallionY, 0.282, 0.151);
  else {
    item.add(new T.TorusGeometry(0.053, 0.007, 5, 24), metal, [0, medallionY, 0.28], [0.29, 0, 0]);
    jewel(item, [0, medallionY, 0.294], 0.052, dye);
  }
  for (const s of sides) {
    const x = s * (female ? 0.186 : 0.247);
    // Nested scalloped shells, with a raised bead and rows of rivets.
    for (let layer = 0; layer < 3; layer++) {
      const rad = (0.169 - 0.014 * layer) * w,
        offset = x + s * layer * 0.035;
      const sections = [
        [0, 0.093, metal],
        [0.42, 0.08, shell],
        [0.67, 0.061, shell],
        [0.72, 0.055, metal],
        [0.77, 0.049, shell],
        [0.94, 0.009, shell],
        [0.987, -0.004, metal],
        [1, -0.019, metal],
        [0.98, -0.027, lining],
      ];
      item.add(
        surface(32, sections.length, (u, j) => {
          const [r, h, c] = sections[j],
            a = 2 * PI * u;
          return [
            [
              offset + sin(a) * rad * r,
              h * w - 0.06 * layer - r ** 2 * (0.036 * cos(a) ** 4 + 0.014 * s * sin(a)),
              rad * r * cos(a),
            ],
            c,
            0.86 + 0.14 * cos(8 * a),
          ];
        }),
        shell,
      );
      for (let i = -2; i <= 2; i++) {
        const a = 0.39 * i;
        item.add(new T.IcosahedronGeometry(0.009), metal, [
          offset + rad * 0.93 * sin(a),
          0.012 - layer * 0.06 - 0.03 * cos(a) ** 4,
          rad * 0.93 * cos(a),
        ]);
      }
    }
    if (style === 'skull') {
      skull(item, x, -0.032, 0.169 * w, 0.135);
      item.branch(
        [
          [x, 0.032, 0],
          [x + s * 0.087, 0.142, -0.019],
          [x + s * 0.098, 0.225, -0.104],
        ],
        0.049,
        metal,
      );
    } else {
      const count = style === 'frost' ? 4 : 3;
      for (let i = 0; i < count; i++) {
        item.add(
          new T.OctahedronGeometry(1).scale(0.034, 0.118 - 0.011 * i, 0.053),
          i % 2 ? shell : metal,
          [x + s * (0.02 + i * 0.034), 0.088 - i * 0.026, -0.032],
          [-0.57, 0, -s * (0.25 + i * 0.24)],
        );
      }
      jewel(item, [x, -0.038, 0.172 * w], 0.041, dye);
    }
    // Engraved scroll and inset stones run across the gorget.
    item.branch(
      [
        [s * 0.026, medallionY - 0.021, 0.275],
        [s * 0.086 * w, medallionY + 0.025, 0.258],
        [s * 0.133 * w, medallionY + 0.072, 0.217],
        [s * 0.1 * w, medallionY + 0.057, 0.237],
      ],
      0.009,
      metal,
    );
    item.add(new T.OctahedronGeometry(0.015), metal, [s * 0.075 * w, medallionY + 0.02, 0.265]);
    if (!light)
      for (let i = 0; i < 3; i++) {
        item.branch(
          [
            [s * 0.017, -0.197 - i * 0.029, 0.235 - i * 0.029],
            [s * 0.105 * w, -0.17 - i * 0.029, 0.208 - i * 0.023],
            [s * 0.195 * w, -0.111 - i * 0.034, 0.09],
          ],
          0.013 - i * 0.002,
          i === 1 ? shell : metal,
        );
      }
  }
  return item.finish('Gorjal', false)!;
}

// A continuous coloured grid for the folds, hem and embroidered lozenge.
// Its upper vertices use the spine weights of the coat; the hem follows the stride.
export function addCape(item: Ornament, style: RelicStyle, female: boolean) {
  const { cloth, lining, metal, stone } = relicDyes[style];
  const length = style === 'skull' ? 0.87 : 1.12;
  const point = (x: number, t: number, offset = 0): [number, number, number] => {
    const a = Math.abs(x),
      fold = cos(x * PI * 5 + 0.36 * sin(t * 6));
    const hem = style === 'skull' ? 0.071 * cos(6 * PI * x) : 0.077 * a;
    return [
      x * ((female ? 0.182 : 0.223) + t * 0.12),
      (female ? 1.464 : 1.498) - t * (length - hem * t ** 3),
      -0.19 - 0.191 * t - 0.084 * t * t + 0.012 * fold + 0.036 * a * a - offset,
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
          return [point(x, 0.51 + (2 * u - 1) * (h + j * thickness * 0.52), 0.005), span < 0.2 ? stone : metal, 0.95];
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
      shader.uniforms.relicGold = { value: new T.Color(relicDyes[style].metal) };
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
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.047,.052,.071),.43);
        diffuseColor.rgb+=relicGold*bevel*fade*(.06+.15*link.y);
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
