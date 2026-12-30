import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModularEquipmentConfig } from '../types/vtt';
import { closedHelm, lineageOf } from './heroLineages';
import { physiqueStrength } from './heroPhysique';

type Point = [number, number, number];
const gold = 0xf6b958, bronze = 0x985324, jade = 0x29d5ca;

// Small ornaments share one mesh per attachment, including the individual
// facets and bands. Coordinates below are in the unposed model's axes.
export class Ornament {
  private pieces: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color: number, at: Point = [0, 0, 0], rot: Point = [0, 0, 0]) {
    // mergeGeometries exige índices em todas as peças ou em nenhuma.
    // Preserve os vértices compartilhados das superfícies, inclusive no skinning.
    const geo = geometry;
    if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
    geo.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at);
    geo.deleteAttribute('uv');
    if (!geo.hasAttribute('color')) {
      const rgb = new THREE.Color(color);
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    this.pieces.push(geo);
  }

  branch(points: Point[], r: number, color: number) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const geo = new THREE.TubeGeometry(curve, 16, 1, 8, false);
    const position = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const t = Math.floor(i / 9) / 16;
      const center = curve.getPointAt(t);
      v.fromBufferAttribute(position, i).sub(center).multiplyScalar(r * (1 - t * 0.99)).add(center);
      position.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    this.add(geo, color);
  }

  finish(name: string, fabric: boolean) {
    if (!this.pieces.length) return null;
    const geo = mergeGeometries(this.pieces);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: fabric ? 0.81 : 0.37, metalness: fabric ? 0.04 : 0.42,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }
}

function makeBraid(color: string) {
  const hair = new Ornament();
  const base = new THREE.Color(color);
  // Three interlaced locks taper into a brass clasp over the left shoulder.
  for (let strand=0; strand<3; strand++) {
    const points: THREE.Vector3[] = [];
    for(let i=0;i<=48;i++) {
      const t=i/48;
      const wave= t*Math.PI*5 + strand*2*Math.PI/3;
      points.push(new THREE.Vector3(
        0.093+0.054*Math.sin(t*Math.PI*0.79)+0.019*Math.cos(wave),
        0.064-t*0.333,
        -0.042+0.276*Math.sin(t*1.58)+0.012*Math.sin(wave*2)
      ));
    }
    const curve = new THREE.CatmullRomCurve3(points);
    const lock = new THREE.TubeGeometry(curve,48,0.019,7,false);
    hair.add(lock,base.clone().multiplyScalar([0.75,1.25,1.7][strand]).getHex());
  }
  hair.add(new THREE.CylinderGeometry(0.037,0.027,0.036,12),gold,[0.131,-0.267,0.237]);
  hair.branch([[0.131,-0.28,0.237],[0.139,-0.333,0.231],[0.162,-0.369,0.216]],0.032,base.getHex());
  return hair.finish('Trança',true);
}

function makeHeadpiece(config: ModularEquipmentConfig) {
  const race = lineageOf(config.race);
  const item = new Ornament();
  const style = config.adornment;
  if (race.id === 'aasimar') {
    for (const radius of [0.137, 0.16]) {
      item.add(new THREE.TorusGeometry(radius, radius > 0.15 ? 0.002 : 0.006, 6, 44),
        gold, [0, 0.26, -0.028], [1.34, 0, 0]);
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.PI * i / 6;
      item.add(new THREE.OctahedronGeometry(0.009).scale(0.8, i % 3 ? 1.3 : 2.6, 0.8),
        i % 3 ? gold : jade, [0.149 * Math.cos(a), 0.26 + Math.sin(a) * 0.034, -0.028 + Math.sin(a) * 0.145]);
    }
  }
  if (style === 'diadem' || style === 'antlers' || style === 'goggles') {
    item.add(new THREE.TorusGeometry(0.108, style === 'goggles' ? 0.012 : 0.005, 6, 32).scale(1, 1.23, 1),
      style === 'goggles' ? 0x663022 : gold, [0, 0.144, 0], [Math.PI / 2, 0, 0]);
  }
  if (style === 'diadem' || style === 'antlers') {
    item.add(new THREE.OctahedronGeometry(0.028).scale(0.69, 1.3, 0.45), gold, [0, 0.145, 0.132]);
    item.add(new THREE.OctahedronGeometry(0.019).scale(0.63, 1.28, 0.42), jade, [0, 0.145, 0.14]);
  }
  for (const s of [-1, 1]) {
    if (race.id === 'tiefling' && !config.hideHorns && style !== 'antlers') {
      item.branch([[s*0.056,0.158,0.048],[s*0.105,0.204,0.034],[s*0.136,0.235,-0.047],
        [s*0.113,0.288,-0.094],[s*0.079,0.349,-0.061]], 0.042, 0x422237);
      item.add(new THREE.TorusGeometry(0.034, 0.005, 6, 16), gold, [s*0.102,0.202,0.036], [0.9, -s*0.66, 0]);
    }
    if (race.id === 'goblin' || race.id === 'drow') {
      item.add(new THREE.TorusGeometry(0.021, 0.004, 6, 16), gold, [s*0.1,0.083,0.005]);
      item.add(new THREE.OctahedronGeometry(0.008).scale(1, 2, 1), jade, [s*0.1,0.058,0.005]);
    }
    if (style === 'goggles') {
      const at: Point = [s*0.043,0.162,0.126];
      item.add(new THREE.TorusGeometry(0.037,0.008,6,24), bronze, at, [0,s*0.29,0]);
      item.add(new THREE.TorusGeometry(0.03,0.0035,6,24), gold, [at[0],at[1],0.133], [0,s*0.29,0]);
      item.add(new THREE.SphereGeometry(0.03,12,8).scale(1,1,0.45),0x147883,at,[0,s*0.29,0]);
      item.add(new THREE.SphereGeometry(0.006,6,4),0xbfffff,[at[0]-0.006,0.174,0.138]);
    }
    if (style === 'diadem') {
      for (let j = 0; j < 4; j++) {
        item.add(new THREE.OctahedronGeometry(0.026).scale(0.34, 1.25 - j*0.14, 0.35),
          j % 2 ? bronze : gold, [s*(0.021+j*0.018),0.157,0.13-j*0.01], [0,0,-s*0.62]);
      }
    }
    if (style === 'antlers') {
      item.branch([[s*0.067,0.151,0.02],[s*0.137,0.222,0],[s*0.15,0.317,-0.051],[s*0.196,0.392,-0.072]],0.023,0x784028);
      item.branch([[s*0.13,0.223,0],[s*0.206,0.265,-0.024],[s*0.243,0.333,-0.044]],0.016,0x985a2f);
      item.branch([[s*0.147,0.294,-0.043],[s*0.111,0.359,0]],0.012,0xb77944);
      for (let i=0;i<4;i++) item.add(new THREE.OctahedronGeometry(0.04).scale(0.42,1.24,0.24),
        i % 2 ? 0xa4b849 : 0x317451, [s*(0.083+i*0.013),0.16+i*0.014,0.066-i*0.022],[0,0,-s*(0.55+i*0.29)]);
    }
  }
  if (config.beard && race.id === 'dwarf') {
    // Overlapping locks start under the jaw and fall over the collar.
    const hair = new THREE.Color(config.hairTint || race.hair);
    for (let j = -3; j <= 3; j++) {
      const offset = j * 0.018;
      const length = 0.215 - Math.abs(j) * 0.026;
      item.branch([[offset,0.038,0.082], [offset*1.14,0.005,0.112],
        [offset,-length*0.58,0.155], [offset*0.49,-length,0.187]],
        0.028,hair.clone().multiplyScalar(j % 2 ? 0.67 : 1).getHex());
    }
    item.add(new THREE.CylinderGeometry(0.032,0.026,0.027,12),gold,[0,-0.159,0.172],[-0.32,0,0]);
  }
  return item.finish('Adorno', false);
}

function makeScarf(hex: string) {
  const item = new Ornament();
  const bands = [
    // radius, height, fold shading
    [0.092,0.039,0.56], [0.127,0.046,1.25], [0.141,0.012,0.74],
    [0.143,-0.002,0.46], [0.169,-0.012,1.12], [0.184,-0.041,0.73],
    [0.214,-0.059,1.25], [0.222,-0.082,0.72], [0.223,-0.088,2], [0.218,-0.1,0.55],
  ];
  const points: number[] = [], colors: number[] = [], indices: number[] = [];
  const count = 40;
  bands.forEach(([radius,y,shade],j) => {
    const dye = new THREE.Color(j === bands.length - 2 ? 0xe7af51 : hex).multiplyScalar(shade);
    for (let i=0; i<count; i++) {
      const a = Math.PI * 2 * i/count;
      const wave = Math.sin(5*a + j*0.45);
      const fall = j / (bands.length - 1);
      const wrinkle = Math.cos(9 * a + j * 0.33) * 0.11 + Math.sin(4 * a - j * 0.25) * 0.12;
      const fold = 1 + wrinkle;
      points.push(Math.sin(a)*radius, y - fall*0.096*Math.pow(Math.abs(Math.cos(a)), 3) +
        0.008*wave + 0.02*Math.sin(a + j*0.23), Math.cos(a)*(radius*0.87 + 0.005*wave) + 0.018);
      colors.push(dye.r * fold, dye.g * fold, dye.b * fold);
      const u = j*count+i, v = j*count+(i+1)%count;
      if(j) indices.push(u-count,u,v, v,v-count,u-count);
    }
  });
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  cloth.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  cloth.setIndex(indices);
  cloth.computeVertexNormals();
  item.add(cloth, 0xffffff);
  item.add(new THREE.CylinderGeometry(0.032,0.032,0.028,12), bronze, [-0.118,-0.068,0.163], [Math.PI/2,-0.55,0]);
  item.add(new THREE.TorusGeometry(0.029,0.0055,6,18), gold, [-0.125,-0.068,0.176], [0,-0.55,0]);
  item.add(new THREE.OctahedronGeometry(0.025).scale(0.84,1.13,0.67), jade, [-0.126,-0.068,0.178]);
  return item.finish('Gola',true);
}

// Reuse immutable geometry across the editor, the board and subsequent outfits.
const ornaments = new Map<string, THREE.Mesh | null>();
export function attachOrnaments(root: THREE.Object3D, bones: Map<string, THREE.Bone>, config: ModularEquipmentConfig) {
  function mount(key: string, build: () => THREE.Mesh | null, anchor: string, parent: string) {
    const pivot = bones.get(parent), reference = bones.get(anchor);
    if (!pivot || !reference) return;
    if (!ornaments.has(key)) {
      const template = build();
      template?.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        obj.castShadow = false;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        obj.material.userData.__heroOrnament = true;
      });
      ornaments.set(key,template);
    }
    const piece = ornaments.get(key)?.clone();
    if (!piece) return;
    reference.getWorldPosition(piece.position);
    if (anchor === 'neck_01') {
      const isFemale = Boolean(config.race?.endsWith('_female'));
      const strength = physiqueStrength(config.physique, isFemale ? 'female' : 'male');
      if (isFemale) {
        piece.scale.z += 0.08 * strength;
      } else {
        piece.scale.x += 0.155 * strength;
        piece.scale.z += 0.24 * strength;
        piece.position.y += 0.014 * strength;
      }
    }
    pivot.attach(piece);
  }
  const lineage = lineageOf(config.race);
  const style = config.hood ? 'none' : config.adornment || 'none';
  if (config.hair === 'hair_braid' && !config.hood && !closedHelm(style)) {
    const dye=config.hairTint || lineage.hair || '#613423';
    mount('braid/'+dye,()=>makeBraid(dye),'Head','Head');
  }
  const braid = lineage.id === 'dwarf' && config.beard;
  if (!closedHelm(style) && (style !== 'none' || braid || ['tiefling','drow','aasimar','goblin'].includes(lineage.id))) {
    root.updateMatrixWorld(true);
    mount([lineage.id, style, !!config.hideHorns || !!config.hood, braid ? config.hairTint || 'copper' : ''].join('/'),
      () => makeHeadpiece({...config, adornment: style, hideHorns: config.hideHorns || config.hood}), 'Head','Head');
  }
  if (config.scarfTint && /^#[a-f0-9]{6}$/i.test(config.scarfTint)) {
    const color = config.scarfTint;
    mount(color, () => makeScarf(color), 'neck_01','spine_03');
  }
}
