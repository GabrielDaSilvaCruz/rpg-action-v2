import * as THREE from 'three';
import type { SceneEnvironment } from '../types/vtt';

const tau = Math.PI * 2;
export interface TreeSite { x: number; y: number; z: number; sc: number; shade: number }

// Seeded per scene so a change in weather doesn't move landmarks.
function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type Ring = [height: number, radius: number, color: number, offsetX?: number, offsetZ?: number];

// Stitch horizontal profiles into one vertex-painted mesh. Keep the same radial
// distortion along each column so outcrops have long vertical fractures.
class Profiles {
  private vertices: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  constructor(private random: () => number) {}

  add(x: number, z: number, rings: Ring[], sides: number, rough = 0, tilt = 0, phase = 0) {
    const start = this.vertices.length / 3;
    const shape = Array.from({ length: sides }, () => this.random() - 0.5);
    const paint = new THREE.Color();
    rings.forEach(([y, radius, color, dx = 0, dz = 0], layer) => {
      paint.setHex(color);
      for (let j = 0; j < sides; j++) {
        const a = phase + tau * j / sides;
        const r = radius * (1 + rough * (shape[j] + 0.35 * (this.random() - 0.5)));
        const light = 1 + rough * (shape[j] * 0.55 + 0.35 * (this.random() - 0.5));
        this.vertices.push(x + dx + r * Math.cos(a), y + tilt * r * shape[j], z + dz + r * Math.sin(a));
        this.colors.push(paint.r * light, paint.g * light, paint.b * light);
        if (!layer) continue;
        const lo = start + (layer - 1) * sides;
        const a0 = lo + j, a1 = lo + (j + 1) % sides;
        if (rings[layer - 1][1]) this.indices.push(a0, a0 + sides, a1);
        if (radius) this.indices.push(a1, a0 + sides, a1 + sides);
      }
    });
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    return geo;
  }
}

// The trees on distant ridges are just a few pixels tall from the board.
// Three overlapping skirts keep the silhouette without modelling every branch.
export function buildRidgePine() {
  const pine = new Profiles(randomStream(661));
  pine.add(0, 0, [[-0.18, 0.19, 0x402a35], [1.25, 0.11, 0x694733]], 4);
  for (let i = 0; i < 3; i++) {
    const y = 0.58 + i * 0.93, w = 1.19 - i * 0.24;
    pine.add(0, 0, [
      [y, w, 0x17373c], [y + 0.39, w * 0.84, 0x396b51], [y + 1.82, 0, 0x98b956, 0.13],
    ], 6, 0.38, 0.35, i * 0.43);
  }
  return pine.geometry();
}

export function buildGroveTree(pine: boolean) {
  const rand = randomStream(pine ? 783 : 27);
  const tree = new Profiles(rand);
  tree.add(0, 0, [
    [-0.23, 0.31, 0x30222a], [0.29, 0.18, 0x543637], [1.3, 0.134, 0x805044, 0.08],
    [2.4, 0.09, 0x503039, -0.04], [3.25, 0.05, 0x392734, 0.1],
  ], 7, 0.32);
  if (pine) {
    for (let i = 0; i < 6; i++) {
      const y = 0.72 + i * 0.46;
      const r = 1.04 - i * 0.116;
      tree.add(0.09 * Math.sin(i), 0, [
        [y + 0.1, 0, 0x182431], [y, r, 0x204c46], [y + 0.24, r * 0.86, 0x337558],
        [y + 0.75, r * 0.38, 0x589355, 0.06], [y + 1.24, 0, 0xb1be65, 0.14],
      ], 12, 0.56, 0.68, i * 0.43);
      // Feathery tips break up the outline of each overlapping skirt.
      for (let j = 0; j < 6; j++) {
        const a = i * 0.9 + j * tau / 6;
        const dx = Math.cos(a) * r, dz = Math.sin(a) * r;
        const h = y + rand() * 0.34;
        tree.add(0, 0, [
          [h - 0.16, 0, 0x3d7457, dx * 1.18, dz * 1.18],
          [h + 0.1, 0.21 * r, 0x38654b, dx * 0.84, dz * 0.84],
          [h + 0.56, 0, 0x78a256, dx * 0.35, dz * 0.35],
        ], 4, 0.36, 0.44, a);
      }
    }
  } else {
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4;
      const r = i === 7 ? 0 : 0.76 - 0.03 * i;
      const x = r * Math.cos(a), z = r * Math.sin(a);
      const y = 1.94 + 0.178 * i + rand() * 0.24;
      const w = 0.55 + rand() * 0.31;
      if (r) tree.add(0, 0, [
        [y - 1.04, 0.093, 0x613e36], [y - 0.47, 0.074, 0x593739, x * 0.8, z * 0.8],
        [y, 0.035, 0x382431, x, z],
      ], 5);
      tree.add(x, z, [
        [y - 0.51, 0, 0x1b353a], [y - 0.28, w * 0.85, 0x265540],
        [y, w, 0x48854c], [y + 0.38, w * 0.73, 0x84a84c, 0.11],
        [y + 0.59, 0, 0xb6bd56, 0.17],
      ], 8, 0.55, 0.56, a);
      const edge = 1.3 + 0.12 * rand();
      tree.add(x * edge, z * edge, [
        [y - 0.48, 0, 0x24433b], [y - 0.23, w * 0.65, 0x427344],
        [y + 0.03, w * 0.54, 0x7c9e50], [y + 0.19, 0, 0x9eb957],
      ], 6, 0.59, 0.6, a);
    }
  }
  return tree.geometry();
}

function watchtower(mesh: Profiles, x: number, y: number, z: number, size: number, roof: boolean) {
  const s = size;
  const top = y + s * 3.6;
  mesh.add(x, z, [
    [y - 0.6, s * 1.24, 0x453d4a], [y + s, s, 0x736575], [top - 0.55*s, 0.88*s, 0xc7b398],
    [top - 0.47*s, 0.91*s, 0x504256], [top - 0.23*s, 1.08*s, 0x947e78],
    [top, 1.08*s, 0xdec6a2], [top, 0, 0x74606a],
  ], 10);
  for (let j = 0; j < 8; j++) {
    const a = tau * j / 8;
    const dx = s * Math.cos(a), dz = s * Math.sin(a);
    if (!roof) mesh.add(x + 0.9*dx, z + 0.9*dz, [
      [top - 0.03, 0.23*s, 0x85757a], [top + 0.4*s, 0.23*s, 0xc9b89e], [top + 0.4*s, 0, 0xdecfb7],
    ], 4, 0, 0, a + Math.PI / 4);
    if (j % 2) mesh.add(x + 0.89*dx, z + 0.89*dz, [
      [y - 0.2, 0.26*s, 0x564456], [top - s, 0.17*s, 0xaf9884], [top - 0.63*s, 0, 0xd5b79a],
    ], 4, 0, 0, a);
  }
  if (roof) mesh.add(x, z, [
    [top - 0.07*s, 0, 0x2c283b], [top, 1.33*s, 0x31273c], [top + 0.4*s, 0.91*s, 0x39506b],
    [top + 2.64*s, 0.115*s, 0x648696], [top + 2.69*s, 0.15*s, 0xffbf55],
    [top + 3.47*s, 0, 0xffdb83],
  ], 10);
}

export function buildHorizon(
  cols: number, rows: number, sea: number, environment: SceneEnvironment,
  sceneId: string, isWater: (x: number, z: number) => boolean
) {
  let seed = cols * 317 + rows;
  for (const c of sceneId) seed = Math.imul(31, seed) + c.charCodeAt(0);
  const rand = randomStream(seed);
  const rock = new Profiles(randomStream(seed + 1));
  const trees: TreeSite[] = [];
  const ridges = [];
  const cx = (cols - 1) / 2, cz = (rows - 1) / 2;
  const snow = environment === 'snow';
  const ash = environment === 'volcano';
  const cap = snow ? 0xe8efff : ash ? 0x85453b : 0x99af58;
  const turf = snow ? 0xacbfcc : ash ? 0x502e35 : 0x557444;
  const ray = (angle: number) => {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const edge = 0.5 * Math.min(cols / Math.abs(dx), rows / Math.abs(dz));
    const gx = THREE.MathUtils.clamp(Math.round(cx + dx * edge), 0, cols - 1);
    const gz = THREE.MathUtils.clamp(Math.round(cz + dz * edge), 0, rows - 1);
    return { dx, dz, edge, ocean: isWater(gx, gz) };
  };

  for (const far of [true, false]) {
    const count = far ? 18 : 13;
    for (let i = 0; i < count; i++) {
      const angle = tau * (i + rand() * 0.62) / count;
      const { dx, dz, ocean } = ray(angle);
      if (ocean && (!far || rand() < 0.32)) continue;
      const distance = Math.hypot(cols, rows) / 2 + (far ? 50 : 29) + rand() * 11;
      ridges.push({
        x: cx + dx * distance, y: sea - 1, z: cz + dz * distance,
        sx: (far ? 21 : 13) + rand() * 14,
        sy: ocean ? 5 + rand() * 11 : far ? 15 + rand() * 21 : 5 + rand() * 10,
        sz: (far ? 14 : 9) + rand() * 10,
        rotY: -angle + Math.PI / 2 + (rand() - 0.5) * 0.92,
      });
    }
  }

  // Break the skyline with groups of stepped bluffs, leaving open sea between islands.
  const phase = rand() * tau;
  for (let i = 0; i < 11; i++) {
    const a = phase + (i + rand() * 0.38) * tau / 11;
    const { dx, dz, edge, ocean } = ray(a);
    const fort = i % 4 === 0;
    if (ocean && !fort && rand() < 0.62) continue;
    const distance = edge + (ocean ? 28 : 17) + rand() * 10;
    const radius = 4.2 + rand() * 3.6;
    const height = sea + (ocean ? 3 : 4.2) + rand() * 6;
    const x = cx + dx * distance, z = cz + dz * distance;
    for (let j = 0; j < 6; j++) {
      const angle = a + j * 2.4;
      const r = j ? radius * (0.26 + rand() * 0.32) : radius;
      const h = j ? sea + (height - sea) * (0.25 + rand() * 0.62) : height;
      const px = j ? x + Math.cos(angle) * radius * 0.93 : x;
      const pz = j ? z + Math.sin(angle) * radius * 0.93 : z;
      rock.add(px, pz, [
        [sea - 2, r * 1.36, 0x374055], [h * 0.41, r * 1.01, 0x64576a],
        [h * 0.66, r * 0.9, 0x897375], [h - 0.51, r * 0.93, 0x564858],
        [h - 0.3, r * 0.97, 0x97816d], [h - 0.13, r * 0.97, turf],
        [h, r * 0.86, cap], [h, r * 0.65, cap], [h, 0, turf],
      ], j ? 7 : 14, 0.35, 0, angle);
      for (let k = 0; k < (j ? 1 : 6); k++) {
        const t = k * 2.4 + angle;
        const sc = 0.22 + rand() * 0.46;
        if (!ash) trees.push({
          x: px + Math.cos(t) * r * 0.58, z: pz + Math.sin(t) * r * 0.58,
          y: h - 0.04, sc, shade: rand(),
        });
      }
    }
    if (fort) {
      const s = radius * 0.22;
      watchtower(rock, x, height, z, s, i !== 4);
      watchtower(rock, x + dz * s * 1.72, height, z - dx * s * 1.72, s * 0.71, i === 4);
      if (i === 0) watchtower(rock, x - dz * s * 1.64, height, z + dx * s * 1.64, s * 0.59, true);
    }
  }
  // Break up long straight strips beyond the playable shoreline. All the
  // outcrops and weathered standing stones share the existing bluff mesh.
  const coast = randomStream(seed + 19);
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const count = nx ? rows : cols;
    let lastSite = -6;
    for (let i = 1; i < count; i++) {
      const bx = nx ? (nx > 0 ? cols - 1 : 0) : i;
      const bz = nz ? (nz > 0 ? rows - 1 : 0) : i;
      const water = isWater(bx, bz);
      if (water === isWater(bx - Math.abs(nz), bz - Math.abs(nx)) || i - lastSite < 5) continue;
      lastSite = i;
      for (let j = 0; j < 9; j++) {
        const depth = 3.4 + j * 1.69 + coast();
        const spread = (water ? 1 : -1) * (Math.sin(j * 1.9) * 1.2 + coast() * 1.45);
        const x = bx + nx * depth + Math.abs(nz) * (spread - 0.5);
        const z = bz + nz * depth + Math.abs(nx) * (spread - 0.5);
        const r = 0.63 + coast() * 1.25;
        const h = sea + 0.26 + r * (0.42 + coast() * 0.68);
        rock.add(x, z, [
          [sea - 0.7, r * 1.24, 0x203744], [sea + 0.19, r, 0x394954],
          [h - 0.18, r * 0.69, 0x655f65], [h, r * 0.56, turf], [h + 0.05, 0, cap],
        ], 7, 0.54, 0.17, j);
        if (j === 4 || j === 6) {
          const top = h + (j === 4 ? 3.1 : 1.8);
          const light = ash ? 0xff9647 : 0x76f6e1;
          rock.add(x, z, [
            [h - 0.3, 0.58, 0x2a313f], [top - 0.62, 0.37, 0x545361, 0.23],
            [top - 0.54, 0.36, light, 0.25], [top - 0.42, 0.36, light, 0.26],
            [top - 0.36, 0.42, 0x3e4459, 0.26], [top, 0, 0xb3a89b, 0.36],
          ], 5, 0.17, 0.04, j);
        } else if (!ash && j % 2) {
          trees.push({ x, y: h, z, sc: 0.51 + coast() * 0.49, shade: coast() });
        }
      }
    }
  }
  return { bluffs: rock.geometry(), trees, ridges };
}

// One wind-animated spray, shared by the whole meadow. The same tip weight
// at the stem and cup junction keeps them connected as the wind changes.
export function buildWildflowers() {
  const positions: number[] = [], colors: number[] = [], tips: number[] = [];
  const paint = new THREE.Color();
  function point(x: number, y: number, z: number, tint: number, tip: number) {
    positions.push(x, y, z);
    paint.setHex(tint);
    colors.push(paint.r, paint.g, paint.b);
    tips.push(tip);
  }
  for (const [x, z, h, tint] of [
    [-0.06, 0.03, 0.36, 0xffefd2], [0.05, -0.07, 0.48, 0xb998ff], [0.08, 0.06, 0.32, 0xffb94a],
  ]) {
    point(x - 0.011, 0, z, 0x264f3d, 0);
    point(x + 0.011, 0, z, 0x264f3d, 0);
    point(x, h, z, 0x96b154, 1);
    for (let i = 0; i < 5; i++) {
      const a = tau * i / 5;
      point(x, h, z, 0xeb903a, 1);
      for (const angle of [a + 0.48, a - 0.48]) {
        point(x + 0.047 * Math.cos(angle), h + 0.034 + 0.014 * Math.sin(angle),
          z + 0.047 * Math.sin(angle), tint, 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aTip', new THREE.Float32BufferAttribute(tips, 1));
  geo.computeVertexNormals();
  return geo;
}
