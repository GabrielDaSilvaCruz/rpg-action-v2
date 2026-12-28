import * as T from 'three';
import type { AttackEffectEvent, Spell } from '../types/vtt';
import { SPELLS } from '../utils/archery';
import { createGatheringRig } from './gatheringRig';

const tau = Math.PI * 2;
const forward = new T.Vector3(0, 0, 1);
const v = () => new T.Vector3();
const light = { transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false };

// Radial falloff shared by the glow around the palm and every projectile.
function glowMap() {
  const data = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const r = Math.hypot(x - 31.5, y - 31.5) / 32;
      data.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 2.6], (64 * y + x) * 4);
    }
  const map = new T.DataTexture(data, 64, 64);
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function sealGeometry() {
  const vertices: number[] = [];
  const point = (r: number, a: number) => vertices.push(r * Math.cos(a), r * Math.sin(a), 0);
  for (const [n, radius] of [
    [72, 1],
    [72, 0.91],
    [6, 0.74],
  ]) {
    for (let i = 0; i < n; i++) {
      point(radius, (tau * i) / n);
      point(radius, (tau * (i + 1)) / n);
    }
  }
  for (let i = 0; i < 36; i++) {
    const a = (tau * i) / 36;
    point(0.91, a);
    point(i % 3 ? 0.86 : 0.75, a);
    if (i % 6 === 0) {
      point(0.74, a);
      point(0.74, a + tau / 3);
      point(1, a);
      point(1.12, a);
    }
  }
  return new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
}

export function createSpellVisual(parent: T.Group) {
  const map = glowMap();
  const gem = new T.IcosahedronGeometry(1, 2);
  const shard = new T.OctahedronGeometry(1);
  const seal = sealGeometry();
  const stamp = new T.Object3D();
  const colors = new T.Color();

  function energy() {
    const root = new T.Group();
    const core = new T.Mesh(
      gem,
      new T.ShaderMaterial({
        uniforms: { rim: { value: new T.Color() }, center: { value: new T.Color() } },
        vertexShader: `
        varying vec3 normalView;
        void main() {
          normalView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
        fragmentShader: `
        varying vec3 normalView;
        uniform vec3 rim, center;
        void main() {
          float facing = max(0.,normalize(normalView).z);
          gl_FragColor = vec4(mix(rim * .55, center, pow(facing, 3.)), 1.);
          #include <colorspace_fragment>
        }`,
      }),
    );
    // Three tapering ribbons follow the distance already travelled, even on close hits.
    const segments = 32;
    const trail = new T.BufferGeometry();
    const points = new T.BufferAttribute(new Float32Array(3 * (segments + 1) * 6), 3);
    points.setUsage(T.DynamicDrawUsage);
    trail.setAttribute('position', points);
    const indices: number[] = [];
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < segments; i++) {
        const k = (j * (segments + 1) + i) * 2;
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    trail.setIndex(indices);
    const ribbons = new T.Mesh(trail, new T.MeshBasicMaterial({ ...light, side: T.DoubleSide, opacity: 0.67 }));
    ribbons.frustumCulled = false;
    const halo = new T.Sprite(new T.SpriteMaterial({ map, ...light }));
    const circle = new T.LineSegments(seal, new T.LineBasicMaterial({ ...light }));
    const sparks = new T.InstancedMesh(shard, new T.MeshBasicMaterial({ ...light }), 60);
    sparks.frustumCulled = false;
    sparks.instanceMatrix.setUsage(T.DynamicDrawUsage);
    root.add(core, halo, circle, sparks, ribbons);
    parent.add(root);
    root.visible = false;
    let previous: Spell | undefined;
    function draw(spell: Spell, time: number, size: number, phase: 'palm' | 'flight' | 'burst', progress: number) {
      const burst = phase === 'burst',
        flying = phase === 'flight';
      const wind = spell === 'wind',
        fire = spell === 'fire',
        water = spell === 'water';
      if (spell !== previous) {
        previous = spell;
        const info = SPELLS[spell];
        core.material.uniforms.center.value.set(info.core);
        core.material.uniforms.rim.value.set(info.color);
        ribbons.material.color.set(info.color);
        circle.material.color.set(info.color);
        halo.material.color.set(info.color);
        for (let i = 0; i < sparks.count; i++) {
          colors.set(i % 4 === 0 ? info.core : fire && i % 2 ? '#ff4522' : info.color);
          sparks.setColorAt(i, colors);
        }
        sparks.instanceColor!.needsUpdate = true;
      }
      root.visible = true;
      const fade = burst ? 1 - progress : 1;
      const pulse = size * (1 + 0.055 * Math.sin(time * 14));
      core.scale.set(pulse, pulse, pulse * (flying ? (wind ? 2.2 : 1.25) : 1)).multiplyScalar(fade);
      core.rotation.set(time * 2, time * 4, 0);
      halo.scale.setScalar(pulse * (burst ? 19 : 11));
      halo.material.opacity = fade;
      circle.visible = !flying || wind;
      circle.scale.setScalar(size * (burst ? 2 + 6 * Math.sqrt(progress) : 2.25));
      circle.rotation.z = time * (water ? -1.6 : 1.45);
      circle.material.opacity = 0.88 * fade;
      const length = Math.min(progress, size * (wind ? 22 : 14));
      ribbons.visible = flying;
      if (flying)
        for (let j = 0; j < 3; j++)
          for (let i = 0; i <= segments; i++) {
            const u = i / segments;
            const a = tau * (j / 3 + u * (wind ? 1.6 : water ? 0.72 : 0.38)) + time * 6;
            const radius = size * (1 - u) * (wind ? 2.05 : 1.04);
            const w = radius * (0.26 + 0.14 * Math.sin(a * 3));
            const x = radius * Math.cos(a);
            const y = radius * Math.sin(a) + (fire ? u * u * 0.14 : 0);
            const k = 2 * (j * (segments + 1) + i);
            points.setXYZ(k, x + w * Math.sin(a), y - w * Math.cos(a), -u * length);
            points.setXYZ(k + 1, x - w * Math.sin(a), y + w * Math.cos(a), -u * length);
          }
      if (flying) points.needsUpdate = true;
      for (let i = 0; i < sparks.count; i++) {
        const seed = (i * 0.618034) % 1;
        const u = (i / sparks.count + time * (fire ? 1.9 : 0.95)) % 1;
        const angle = i * 2.4 + time * 3;
        const radius = size * (1 + seed);
        let width = size * (0.035 + seed * 0.1);
        if (burst) {
          const z = 2 * seed - 1;
          const d = radius * (1 + Math.sqrt(progress) * 5);
          const ring = d * Math.sqrt(1 - z * z);
          stamp.position.set(
            ring * Math.cos(angle - time * 3),
            ring * Math.sin(angle - time * 3) - progress ** 2 * 0.37,
            d * z,
          );
          width *= fade * 1.65;
        } else if (flying) {
          const twist = u * tau * (wind ? 3 : 1.5) + time * 9 + ((i % 3) * tau) / 3;
          const a = wind || water ? twist : angle;
          const r = radius * (wind ? 1.4 : 1) * (1 - u * 0.85);
          stamp.position.set(r * Math.cos(a), r * Math.sin(a) + (fire ? u * 0.24 : 0), -u * length);
          width *= 1.2 - u;
        } else {
          const r = radius * (1 + u * 0.8);
          stamp.position.set(r * Math.cos(angle), r * Math.sin(angle), (u - 0.5) * size * 2);
          width *= Math.sin(u * Math.PI);
        }
        stamp.scale.set(width, width * (fire ? 1.8 : 1), width * (flying ? (wind ? 4 : 2.5) : 1));
        stamp.updateMatrix();
        sparks.setMatrixAt(i, stamp.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
    }
    function dispose() {
      parent.remove(root);
      sparks.dispose();
      trail.dispose();
      for (const part of [core, halo, circle, sparks, ribbons]) part.material.dispose();
    }
    return { root, draw, dispose };
  }

  const palm = energy();
  const shots: {
    effect: AttackEffectEvent;
    born: number;
    fx: ReturnType<typeof energy>;
    start: T.Vector3;
    end: T.Vector3;
    landed: boolean;
  }[] = [];
  let rig: ReturnType<typeof createGatheringRig> | undefined;
  let caster: string | undefined;
  const head = v(),
    left = v(),
    right = v();
  const angles = new T.Euler(0, 0, 0, 'YXZ');
  const tilt = new T.Quaternion();
  return {
    palm: palm.root,
    restore(clear = false) {
      rig?.restore();
      palm.root.visible = false;
      if (clear) {
        rig = undefined;
        caster = undefined;
      }
    },
    pose(
      id: string,
      visual: T.Object3D,
      base: T.Vector3,
      direction: T.Vector3,
      spell: Spell,
      crouched: boolean,
      scale: number,
      lift: number,
      draw: number,
      releaseAge: number,
      now: number,
    ) {
      if (rig?.model !== visual) rig = createGatheringRig(visual);
      caster = id;
      const yaw = Math.atan2(direction.x, direction.z);
      const pitch = Math.asin(T.MathUtils.clamp(direction.y, -1, 1));
      const thrust = 1 - T.MathUtils.smoothstep(releaseAge, 0.04, 0.38);
      rig.begin(
        yaw,
        (crouched ? -0.9 : 0.05) * lift,
        (-0.32 - 0.19 * thrust) * lift,
        (-pitch - (crouched ? 0.98 : 0)) * lift,
      );
      if (!rig.headPosition(head))
        head.copy(base).addScaledVector(T.Object3D.DEFAULT_UP, (crouched ? 0.86 : 1.22) * scale);
      palm.root.quaternion.setFromEuler(angles.set(-pitch, yaw, 0));
      left
        .set(0.29, -0.16 + 0.07 * draw, 0.45 - draw * 0.09 + thrust * 0.19)
        .applyQuaternion(palm.root.quaternion)
        .multiplyScalar(scale)
        .add(head);
      right
        .set(-0.34, -0.34 + 0.08 * draw, 0.25 + 0.11 * thrust)
        .applyQuaternion(palm.root.quaternion)
        .multiplyScalar(scale)
        .add(head);
      rig.left(left, lift);
      rig.right(right, lift, 0.22);
      rig.holdTool(tilt.setFromEuler(angles.set(0.28 + thrust * 0.55 - draw * 0.26, yaw, 0.12)), lift, 0);
      palm.root.position.copy(left).addScaledVector(direction, 0.13 * scale);
      palm.draw(
        spell,
        now / 1000,
        (0.04 + draw * 0.041) * scale * Math.max(0.001, lift) * (1 - 0.82 * thrust),
        'palm',
        draw,
      );
    },
    fire(effect: AttackEffectEvent, now: number) {
      if (!effect.spell || !effect.arrow || !Object.hasOwn(SPELLS, effect.spell)) return;
      const fx = energy();
      const start =
        caster === effect.attackerId && palm.root.visible
          ? palm.root.position.clone()
          : v().set(effect.fromX, effect.arrow.fromY, effect.fromZ);
      const end = v().set(effect.toX, effect.arrow.toY, effect.toZ);
      fx.root.quaternion.setFromUnitVectors(forward, end.clone().sub(start).normalize());
      shots.push({ effect, born: now, fx, start, end, landed: false });
    },
    step(now: number, impact: (effect: AttackEffectEvent) => void) {
      for (let i = shots.length - 1; i >= 0; i--) {
        const shot = shots[i],
          { effect, fx, start, end } = shot;
        const { flightMs, charge, contact } = effect.arrow!;
        const age = now - shot.born;
        const burst = (age - flightMs) / 460;
        if (burst >= 0 && !shot.landed) {
          shot.landed = true;
          if (contact) impact(effect);
        }
        if (burst >= 1 || (burst >= 0 && !contact)) {
          fx.dispose();
          shots.splice(i, 1);
          continue;
        }
        fx.root.position.lerpVectors(start, end, Math.min(1, age / flightMs));
        fx.draw(
          effect.spell!,
          now / 1000,
          0.068 + charge * 0.056,
          burst < 0 ? 'flight' : 'burst',
          burst < 0 ? start.distanceTo(fx.root.position) : burst,
        );
      }
    },
    dispose() {
      rig?.restore();
      for (const shot of shots) shot.fx.dispose();
      shots.length = 0;
      palm.dispose();
      for (const resource of [map, gem, shard, seal]) resource.dispose();
    },
  };
}
