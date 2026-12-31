import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Roast } from '../types/vtt';
import { roastProgress } from '../utils/cooking';
import { applySkylight } from './surfaceFinish';
import { fish, wildlifeModels } from './wildlifeModels';

type Point = [number, number, number];
type Metal = { darkIron: T.Material; brassMat: T.Material };

function rod(parent: T.Group, mat: T.Material, a: Point, b: Point, r: number, top = r) {
  const start = new T.Vector3(...a);
  const end = new T.Vector3(...b);
  const part = new T.Mesh(new T.CylinderGeometry(top, r, start.distanceTo(end), 9), mat);
  part.position.lerpVectors(start, end, .5);
  part.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), end.sub(start).normalize());
  parent.add(part);
}

// As pedras e a lenha são agrupadas por material junto com o restante do cenário.
export function buildFirePit(group: T.Group, stoneMap: T.Texture, woodMap: T.Texture) {
  const stones = [0xb5af9f, 0x8a8991, 0x9c9485].map(color => new T.MeshStandardMaterial({ color, map: stoneMap, roughness: .98 }));
  const bark = new T.MeshStandardMaterial({ color: 0x633421, map: woodMap });
  const cut = new T.MeshStandardMaterial({ color: 0xda9452, map: woodMap });
  const coal = new T.MeshStandardMaterial({ color: 0x251924, roughness: 1 });
  const ember = new T.MeshStandardMaterial({ color: 0x891407, emissive: 0xff3500, emissiveIntensity: 1.65 });
  rod(group, coal, [0, .005, 0], [0, .074, 0], .59, .54);
  for (let i = 0; i < 15; i++) {
    const a = i * Math.PI * 2 / 15;
    const r = .59 + .018 * Math.cos(7 * i);
    const stone = new T.Mesh(new T.DodecahedronGeometry(1), stones[(i * 7 + Math.floor(i / 4)) % 3]);
    stone.scale.set(.16 + .012 * Math.sin(i * 9), .118 + .032 * Math.cos(i * 4), .135);
    stone.position.set(r * Math.sin(a), stone.scale.y * .77, r * Math.cos(a));
    stone.rotation.set(.31 * Math.sin(i), a, i * .17, 'YXZ');
    group.add(stone);
  }
  for (let i = 0; i < 45; i++) {
    const r = .44 * Math.sqrt((i + .5) / 45);
    const c = new T.Mesh(new T.IcosahedronGeometry(.067), i % 3 ? ember : coal);
    c.position.set(r * Math.sin(i * 2.4), .084, r * Math.cos(i * 2.4));
    c.scale.set(1.24, .4 + .28 * Math.cos(i), .82);
    c.rotation.y = i;
    group.add(c);
  }
  for (const sign of [-1, 1]) {
    for (let layer = 0; layer < 2; layer++) {
      const p = (x: number): Point => layer ? [.18 * sign + x * .2, .23 - x * .06, x] : [x, .13, .19 * sign - x * .18];
      rod(group, bark, p(-.43), p(.43), .072, .064);
      rod(group, coal, p(-.26), p(.23), .075, .071);
      for (const side of [-1, 1]) {
        rod(group, cut, p(side * .424), p(side * .436), .051);
        rod(group, bark, p(side * .436), p(side * .438), .025);
      }
    }
  }
}

function createMeal(ingredient: string) {
  const index = fish.findIndex(([name]) => name === ingredient);
  const parts: T.BufferGeometry[] = [];
  const raw: number[] = [], cooked: number[] = [];
  const color = new T.Color();
  if (index >= 0) {
    // Mantém as mesmas nadadeiras, cauda e pintas do peixe fisgado.
    const models = wildlifeModels();
    const { group } = models.fish(index);
    group.rotation.y = Math.PI / 2;
    group.scale.setScalar(.94 / (.54 + fish[index][7]));
    group.position.x = fish[index][7] * group.scale.x / 2;
    group.updateMatrixWorld();
    group.traverse(obj => {
      if (!(obj instanceof T.Mesh)) return;
      const g = obj.geometry.clone();
      g.morphAttributes = {};
      g.morphTargetsRelative = false;
      g.applyMatrix4(obj.matrixWorld);
      const c = g.attributes.color;
      const crust = new T.Color();
      for (let i = 0; i < c.count; i++) {
        color.fromBufferAttribute(c, i);
        raw.push(color.r, color.g, color.b);
        const value = color.r * .3 + color.g * .55 + color.b * .15;
        crust.setHex(0xef8936).multiplyScalar(.25 + value);
        if (value > .02) color.lerp(crust, .8);
        cooked.push(color.r, color.g, color.b);
      }
      g.deleteAttribute('color');
      parts.push(g);
    });
    models.dispose();
  } else {
    const flesh = [0xef9c87, 0xe37924], sear = [0xc3665b, 0x8c3617], bone = [0xfff1cc, 0xffdf99];
    function oval(center: Point, scale: Point, tint: number[], tilt = 0) {
      const g = new T.SphereGeometry(1, scale[0] > .3 ? 56 : 16, scale[0] > .3 ? 32 : 10);
      g.scale(...scale).rotateZ(tilt).translate(...center);
      g.deleteAttribute('uv');
      const a = new T.Color(tint[0]), b = new T.Color(tint[1]);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const cuts = x - center[0] + z * .32;
        const score = scale[0] > .3 && Math.abs(cuts) < .16
          ? T.MathUtils.smoothstep(Math.abs(y), .06, .14) * T.MathUtils.smoothstep(Math.cos(57 * cuts), .05, .95)
          : 0;
        const v = .89 + .26 * Math.sin(x * 37 + y * 24 + z * 59) + .12 * Math.cos(x * 124 - z * 67);
        raw.push(a.r, a.g, a.b);
        color.copy(b).multiplyScalar(v * (1 - .86 * score));
        cooked.push(color.r, color.g, color.b);
      }
      parts.push(g);
    }
    if (ingredient === 'Carne de Ave') {
      oval([-.025, 0, 0], [.325, .209, .188], flesh, -.08);
      for (const s of [-1, 1]) {
        oval([-.17, -.023, .166 * s], [.133, .072, .053], sear, .46);
        oval([-.1, .028, .17 * s], [.116, .048, .042], flesh, -.21);
        oval([.18, -.034, .14 * s], [.172, .094, .093], flesh, .4);
        oval([.345, .056, .14 * s], [.081, .027, .026], bone, .56);
        for (const dy of [-.017, .017]) oval([.406, .096 + dy, .14 * s], [.033, .025, .033], bone);
      }
    } else {
      oval([-.102, 0, 0], [.305, .208, .217], flesh, .05);
      oval([.122, 0, 0], [.192, .143, .135], sear, -.09);
      oval([.335, 0, 0], [.145, .052, .055], bone);
      for (const s of [-1, 1]) oval([.43, .044 * s, 0], [.059, .047, .063], bone);
    }
  }
  const geom = mergeGeometries(parts);
  geom.setAttribute('color', new T.Float32BufferAttribute(raw, 3));
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .48, side: T.DoubleSide });
  applySkylight(mat);
  const mesh = new T.Mesh(geom, mat);
  mesh.name = ingredient;
  mesh.castShadow = mesh.receiveShadow = true;
  let last = -1;
  return {
    mesh,
    brown(progress: number) {
      const step = Math.round(progress * 64);
      if (step === last) return;
      last = step;
      const colors = geom.attributes.color;
      for (let i = 0; i < raw.length; i++) colors.array[i] = raw[i] + (cooked[i] - raw[i]) * step / 64;
      colors.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      geom.dispose();
      mat.dispose();
    },
  };
}

export function createSpit(kind: 'campfire' | 'fireplace' | 'brazier', { darkIron, brassMat }: Metal) {
  const rack = new T.Group(), spindle = new T.Group();
  rack.add(spindle);
  spindle.position.y = .84;
  if (kind === 'fireplace') {
    rack.position.set(0, .14, .18);
    rack.scale.setScalar(.55);
  } else if (kind === 'brazier') {
    rack.position.y = .49;
    rack.scale.setScalar(.84);
  }
  rack.visible = kind === 'campfire';
  for (const s of [-1, 1]) {
    const x = s * .56;
    for (const side of [-1, 1]) {
      // No braseiro, o suporte se prende à borda da cuba. Na lareira, cabe no piso de pedra.
      const foot: Point = kind === 'brazier' ? [s * .295, .055, side * .165]
        : kind === 'fireplace' ? [s * .34, -.036, side * .19] : [x, 0, side * .355];
      const tip: Point = [x, .934, -side * .04];
      const along = (t: number): Point => new T.Vector3(...foot).lerp(new T.Vector3(...tip), t).toArray();
      rod(rack, darkIron, foot, tip, .026, .018);
      rod(rack, brassMat, along(.028), along(.086), .033);
    }
    rod(rack, brassMat, [x - .033, .84, 0], [x + .033, .84, 0], .054);
    rod(spindle, brassMat, [s * .485, 0, 0], [s * .514, 0, 0], .035);
    for (const side of [-1, 1]) {
      rod(spindle, darkIron, [s * .49, 0, 0], [s * .437, 0, side * .063], .012);
      rod(spindle, darkIron, [s * .437, 0, side * .063], [s * .193, 0, side * .063], .012, .004);
    }
  }
  rod(spindle, darkIron, [-.65, 0, 0], [.65, 0, 0], .017);
  rod(spindle, darkIron, [.64, 0, 0], [.64, .122, 0], .017);
  rod(spindle, brassMat, [.64, .122, 0], [.78, .122, 0], .024, .032);
  let meal: ReturnType<typeof createMeal> | undefined;
  function update(roast: Roast | undefined, now: number) {
    if (meal && meal.mesh.name !== roast?.ingredient) {
      meal.dispose();
      meal = undefined;
    }
    rack.visible = kind === 'campfire' || !!roast;
    if (!roast) {
      spindle.rotation.x = 0;
      return;
    }
    if (!meal) {
      meal = createMeal(roast.ingredient);
      meal.mesh.userData.miniId = rack.userData.miniId;
      spindle.add(meal.mesh);
    }
    const progress = roastProgress(roast, now);
    spindle.rotation.x = progress * Math.PI * 4;
    meal.brown(progress);
  }
  return { rack, spindle, update };
}
