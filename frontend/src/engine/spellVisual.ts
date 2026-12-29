import * as T from 'three';
import type { AttackEffectEvent, Spell } from '../types/vtt';
import { createPlume, dropletGeometry, splashGeometry, spellAura, spellSurface, vortexGeometry } from './elementalEffects';
import { spiritFlight, type SpiritFlight } from './spiritFlight';
import { spiritGeometry, spiritMaterial } from './spellSpirits';
import { SPELLS } from '../utils/archery';
import { createGatheringRig } from './gatheringRig';

const tau = Math.PI * 2;
const forward = new T.Vector3(0, 0, 1);
const v = () => new T.Vector3();
const light = { transparent: true, depthWrite: false, toneMapped: false };
// Acima do oceano/nuvens/clima (renderOrder 1..5) e abaixo de marcadores/UI 3D (15+).
const SPELL_ORDER = 8;

// Only the visual tail is stretched. Flight and the hit callback use server time.
const impactTiming: Record<Spell, { durationMs: number; speed: number }> = {
  fire: { durationMs: 460, speed: 1 },
  water: { durationMs: 460, speed: 1 },
  wind: { durationMs: 2000, speed: .38 },
  poison: { durationMs: 1800, speed: .35 },
};

const auraColors = { fire: 0xff3800, water: 0x0067ed, wind: 0x3674be, poison: 0x8c165f };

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
  const disc = new T.CircleGeometry(1, 48);
  const gem = new T.IcosahedronGeometry(1, 2);
  const shard = new T.OctahedronGeometry(1);
  const seal = sealGeometry();
  const quad = new T.PlaneGeometry(1, 1);
  const dragon = spiritGeometry(false);
  const serpent = spiritGeometry(true);
  const vortex = vortexGeometry();
  const splash = splashGeometry();
  const ring = new T.RingGeometry(.94, 1, 48);
  const drop = dropletGeometry();
  const inverse = new T.Quaternion();
  const stamp = new T.Object3D();
  const colors = new T.Color();

  function energy() {
    const root = new T.Group();
    const core = new T.Mesh(gem, spellSurface());
    const plume = createPlume(quad);
    const spirit = new T.Mesh(dragon, spiritMaterial());
    spirit.renderOrder = SPELL_ORDER + 1;
    spirit.frustumCulled = false;
    const spine: T.Vector3[] = spirit.material.uniforms.spine.value;
    const rights: T.Vector3[] = spirit.material.uniforms.rights.value;
    const track = v(), axis = v(), across = v(), radial = v();
    const swirl = new T.Mesh(vortex, new T.MeshBasicMaterial({
      ...light, side: T.DoubleSide, vertexColors: true,
    }));
    swirl.material.forceSinglePass = true;
    const crown = new T.Mesh(splash, new T.MeshBasicMaterial({
      ...light, side: T.DoubleSide, vertexColors: true,
    }));
    crown.material.forceSinglePass = true;
    const ripple = new T.Mesh(ring, new T.MeshBasicMaterial({
      ...light, side: T.DoubleSide, color: 0x9afaff,
    }));
    const up = v();
    // Three tapering ribbons follow the distance already travelled, even on close hits.
    const segments = spine.length-1;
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
    ribbons.material.forceSinglePass = true;
    ribbons.frustumCulled = false;
    const halo = new T.Mesh(disc, spellAura());
    halo.renderOrder = SPELL_ORDER;
    const circle = new T.LineSegments(seal, new T.LineBasicMaterial({ ...light }));
    const sparks = new T.InstancedMesh<T.BufferGeometry, T.MeshBasicMaterial>(shard, new T.MeshBasicMaterial({ ...light }), 60);
    sparks.frustumCulled = false;
    sparks.instanceMatrix.setUsage(T.DynamicDrawUsage);
    for (const part of [plume, swirl, crown, ripple, ribbons, circle, sparks]) {
      part.renderOrder = SPELL_ORDER + 2;
    }
    root.add(core, halo, circle, sparks, ribbons, plume, swirl, crown, ripple, spirit);
    parent.add(root);
    root.visible = false;
    let previous: Spell | undefined;
    function draw(spell: Spell, time: number, size: number, phase: 'palm' | 'flight' | 'burst', progress: number, distance = 0, path?: SpiritFlight) {
      const burst = phase === 'burst',
        flying = phase === 'flight';
      const wind = spell === 'wind',
        fire = spell === 'fire',
        water = spell === 'water';
      if (spell !== previous) {
        previous = spell;
        spirit.geometry = water ? serpent : dragon;
        spirit.material.uniforms.water.value = water;
        sparks.geometry = water ? drop : shard;
        if (sparks.material.vertexColors !== water) {
          sparks.material.vertexColors = water;
          sparks.material.needsUpdate = true;
        }
        core.material.uniforms.element.value = water ? 1 : wind ? 2 : 0;
        const info = SPELLS[spell];
        core.material.uniforms.center.value.set(info.core);
        core.material.uniforms.rim.value.set(info.color);
        ribbons.material.color.set(fire ? 0xffbc25 : 0xe0ffff);
        circle.material.color.set(spell === 'poison' ? 0xff80ce : info.color);
        halo.material.uniforms.tint.value.set(auraColors[spell]);
        halo.material.uniforms.highlight.value.set(spell === 'poison' ? 0xff68be : info.core);
        for (let i = 0; i < sparks.count; i++) {
          colors.set(water ? 0xffffff : i % 4 === 0 ? info.core : fire && i % 2 ? '#ff4522' : info.color);
          sparks.setColorAt(i, colors);
        }
        sparks.instanceColor!.needsUpdate = true;
      }
      root.visible = true;
      const fade = burst ? 1 - progress : 1;
      const pulse = size * (1 + 0.055 * Math.sin(time * 14));
      const smoke = spell === 'poison';
      const palm = phase === 'palm';
      const grow = T.MathUtils.smoothstep(distance, 0, 1.65);
      const base = size * (water ? 33 : 24);
      const length = path ? path.trailLength(distance,base) : Math.min(distance,base);
      up.copy(T.Object3D.DEFAULT_UP).applyQuaternion(inverse.copy(root.quaternion).invert());
      // Follow the same curve for the mesh, foam, embers and streamers.
      const along = (back: number, out: T.Vector3) => {
        if (!path) return out.set(0,0,-back);
        return path.at(distance-back,out).sub(root.position).applyQuaternion(inverse);
      };
      spirit.visible = !!path && grow > .02 && (!burst || progress < .55);
      if (spirit.visible && path) {
        const scale = size * (water ? 2.42 : 2.58) * (.35 + .65*grow);
        const offset = scale * (water ? 1.61 : 1.65) * grow;
        const span = Math.max(.01, length - offset);
        spirit.scale.setScalar(scale);
        spirit.position.set(0,0,-offset);
        for (let i=0; i<spine.length; i++) {
          const t = i/(spine.length-1);
          const back = T.MathUtils.lerp(Math.min(span,.36*scale),span,t)*fade;
          const point = along(offset + back, spine[i]);
          point.sub(spirit.position).divideScalar(scale);
          point.lerp(track.set(0,0,-back/scale),1-T.MathUtils.smoothstep(back,0,scale*3.8));
        }
        // Parallel transport keeps the flowing fins from flipping at vertical bends.
        for (let i=0; i<spine.length; i++) {
          axis.subVectors(spine[Math.max(0,i-1)],spine[Math.min(i+1,spine.length-1)]).normalize();
          const r = rights[i];
          if (i) r.copy(rights[i-1]);
          else r.set(1,0,0);
          r.addScaledVector(axis,-r.dot(axis));
          if (r.lengthSq()<.0001) r.set(0,1,0).cross(axis);
          r.normalize();
        }
        spirit.material.uniforms.clock.value = time;
        spirit.material.uniforms.jaw.value = path.jaw;
        spirit.material.uniforms.fade.value = grow * (burst ? 1 - T.MathUtils.smoothstep(progress,.03,.55) : 1);
      }
      core.visible = !smoke && (palm || !flying || grow < 1);
      core.renderOrder = SPELL_ORDER + 1;
      core.material.uniforms.clock.value = time;
      core.material.uniforms.fade.value = fade;
      core.scale.setScalar(pulse * fade * (wind ? 1.16 : 1));
      swirl.visible = wind;
      // Raise the widening cone so the tip keeps skimming the original flight line.
      const funnel = pulse * (palm ? 1.12 : burst ? 9.2 + progress*4 : 1.12 + grow*8.08);
      swirl.scale.setScalar(funnel);
      swirl.position.copy(up).multiplyScalar(.92*Math.max(0,funnel-pulse*4.6));
      swirl.quaternion.copy(inverse);
      swirl.rotateY(time*8);
      swirl.material.opacity = .88 * (burst ? 1 - T.MathUtils.smoothstep(progress, .38, 1) : 1);
      crown.visible = ripple.visible = water && burst;
      if (ripple.visible) {
        crown.quaternion.copy(inverse);
        const radius = size*(1+progress*10);
        crown.scale.set(radius, size*7*Math.sin(progress*Math.PI), radius);
        crown.material.opacity = fade*.74;
        ripple.quaternion.setFromUnitVectors(forward, up);
        ripple.scale.setScalar(size * (1 + Math.sqrt(progress)*11));
        ripple.material.opacity = fade*.8;
      }
      core.rotation.set(time * 2, time * 4, 0);
      const skull = smoke && burst;
      halo.material.uniforms.skull.value = skull;
      halo.renderOrder = skull ? SPELL_ORDER + 3 : SPELL_ORDER;
      halo.position.copy(up).multiplyScalar(skull ? .48+progress*1.05 : 0);
      halo.scale.setScalar(skull ? (size+.055)*(6.6+progress*1.8) : burst ? size*12 : pulse*(palm ? 4.8 : 7));
      halo.material.uniforms.clock.value = time;
      halo.material.uniforms.impact.value = burst ? progress : -1;
      circle.visible = phase === 'palm';
      circle.scale.setScalar(size * (2.14 + .24 * progress));
      circle.rotation.z = time * (water ? -1.6 : 1.45);
      circle.material.opacity = 0.88 * fade;

      plume.visible = fire || smoke;
      const cloud = palm ? 1 : burst ? 1.65 + progress*1.45 : 1 + grow*(fire ? .95 : 1.5);
      if (plume.visible) {
        plume.material.uniforms.smoke.value = smoke;
        plume.material.uniforms.clock.value = time;
        plume.material.uniforms.fade.value = fade;
        for (let i = 0; i < plume.count; i++) {
          const seed = ((i*29 + i*i*7)%83)/83;
          const u = (i/plume.count + time*(smoke ? .72 : 2.3))%1;
          const a = i*2.4 + (burst ? 0 : time*.95 + u*1.6);
          const spread = size * (burst ? (1+progress*6)*seed : .8+seed*.44) * (smoke ? 1 : 1-u*.62);
          const width = size * cloud * (smoke ? 3.8+seed*1.9 : (2.2-u*1.5)*(.75+.48*seed)) * Math.sin(Math.PI*u)**.42;
          stamp.position.set(spread*Math.sqrt(cloud)*Math.cos(a), spread*Math.sqrt(cloud)*Math.sin(a),
            flying ? -u*length : (seed-.5)*size*(burst ? 12*progress : 1.8));
          if (fire && flying) {
            stamp.position.z = 0;
            stamp.position.add(along((.14+.86*u)*length,track));
            stamp.position.addScaledVector(up, width*.52);
          }
          if (smoke && flying) {
            stamp.position.x += Math.sin(7*u-time*3)*size*u*3;
            stamp.position.y += size*grow*(1-u)*2;
          }
          stamp.position.addScaledVector(up, size*(u*(flying ? (smoke ? 5 : 2.3) : smoke ? 3 : 2.4) - .5 + (burst ? progress*3 : 0)));
          stamp.scale.set(width, width*(smoke ? 1 : 1.75 + seed*1.45), width);
          stamp.updateMatrix();
          plume.setMatrixAt(i,stamp.matrix);
        }
        plume.instanceMatrix.needsUpdate = true;
      }
      ribbons.material.opacity = water ? .65 : .38;
      ribbons.visible = flying && spirit.visible;
      if (ribbons.visible) {
        // Sheets of foam and fire peel off the surface in the local frame of each ring.
        for (let i=0; i<=segments; i++) {
          const u = i/segments;
          const center = track.copy(spine[i]).multiplyScalar(spirit.scale.x).add(spirit.position);
          axis.subVectors(spine[Math.max(0,i-1)],spine[Math.min(i+1,segments)]).normalize();
          across.crossVectors(axis,rights[i]);
          const radius = spirit.scale.x * Math.sqrt(1-u) * (water ? .96 : 1.09);
          for (let j=0; j<3; j++) {
            const a = tau*(j/3+u*1.4)+time*2.5;
            const wave = Math.sin(32*u-time*5+j*1.73);
            const r = radius*(1.04+.26*wave);
            const w = radius*(water ? .12 : .065)*Math.sin(Math.PI*u)*(.68+.32*Math.cos(53*u-time*7));
            radial.copy(rights[i]).multiplyScalar(Math.cos(a)).addScaledVector(across,Math.sin(a));
            const k = 2*(j*spine.length+i);
            points.setXYZ(k,center.x+radial.x*r,center.y+radial.y*r,center.z+radial.z*r);
            points.setXYZ(k+1,center.x+radial.x*(r+w),center.y+radial.y*(r+w),center.z+radial.z*(r+w));
          }
        }
        points.needsUpdate = true;
      }
      sparks.visible = !smoke;
      if (smoke) return;
      for (let i = 0; i < sparks.count; i++) {
        const seed = ((i*73 + i*i*17) % 137) / 137;
        const u = (i / sparks.count + time * (fire ? 1.9 : 0.95)) % 1;
        const angle = i * 2.4 + time * 3;
        const radius = size * (1 + seed);
        let width = size * (0.035 + seed * 0.1);
        if (water && burst) {
          // Ballistic droplets spread in world space even when aiming up or down.
          const a = i*2.4 + seed;
          const r = radius*(.4 + 5*progress);
          const height = size*progress*(6 + seed*9 - progress*17);
          stamp.position.set(r*Math.cos(a),height,r*Math.sin(a)).applyQuaternion(inverse);
          width *= 1.85 * Math.sqrt(fade);
        } else if (burst) {
          const z = 2 * seed - 1;
          const d = radius * (1 + Math.sqrt(progress) * 5);
          const ring = d * Math.sqrt(1 - z * z);
          stamp.position.set(
            ring * Math.cos(angle - time * 3),
            ring * Math.sin(angle - time * 3) - progress ** 2 * 0.37,
            d * z,
          );
          width *= fade * 2.15;
        } else if (flying) {
          const twist = u * tau * (wind ? 3 : 1.5) + time * 9 + ((i % 3) * tau) / 3;
          const a = wind ? twist + seed*2 : water ? twist : angle;
          const r = radius * (1 + grow*2.4) * (1 - u * 0.85);
          stamp.position.set(r * Math.cos(a), r * Math.sin(a) + (fire ? u * 0.24 : 0), -u * length);
          if (path) {
            stamp.position.z = 0;
            stamp.position.add(along(u*length,track));
          }
          if (wind) {
            const orbit = funnel * (.27+u*u) * (.85+seed*.48);
            stamp.position.set(orbit*Math.cos(a), (u-.32)*funnel*3, orbit*Math.sin(a))
              .applyQuaternion(inverse).add(swirl.position);
          }
          width *= 1.55 - u;
        } else {
          const r = radius * (1 + u * 0.8);
          stamp.position.set(r * Math.cos(angle), r * Math.sin(angle), (u - 0.5) * size * 2);
          width *= Math.sin(u * Math.PI);
        }
        if (water && !burst) width *= 1.12;
        stamp.scale.set(width, width * (fire || water ? 1.8 : 1), width * (flying ? (wind ? 2 : 2.5) : 1));
        stamp.updateMatrix();
        sparks.setMatrixAt(i, stamp.matrix);
      }
      sparks.instanceMatrix.needsUpdate = true;
    }
    function dispose() {
      parent.remove(root);
      sparks.dispose();
      plume.dispose();
      trail.dispose();
      for (const part of [core, halo, circle, sparks, ribbons, plume, swirl, crown, ripple, spirit]) part.material.dispose();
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
    path?: SpiritFlight;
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
      rig.castLeft(palm.root.quaternion, left, lift, thrust);
      palm.root.position.copy(left).addScaledVector(direction, (0.13 - .095 * thrust) * scale);
      palm.draw(
        spell,
        now / 1000,
        (0.057 + draw * 0.062) * scale * Math.max(0.001, lift) * (1 - 0.82 * thrust),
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
      const dir = end.clone().sub(start).normalize();
      fx.root.rotation.set(-Math.asin(dir.y), Math.atan2(dir.x, dir.z), 0, 'YXZ');
      const path = effect.spell === 'water' || effect.spell === 'fire' ? spiritFlight(start,end,effect) : undefined;
      shots.push({ effect, born: now, fx, start, end, path, landed: false });
    },
    step(now: number, impact: (effect: AttackEffectEvent) => void) {
      for (let i = shots.length - 1; i >= 0; i--) {
        const shot = shots[i],
          { effect, fx, start, end } = shot;
        const { flightMs, charge, contact } = effect.arrow!;
        const age = now - shot.born;
        const spell = effect.spell!;
        const { durationMs, speed } = impactTiming[spell];
        const sinceHit = age - flightMs;
        const burst = sinceHit / durationMs;
        if (burst >= 0 && !shot.landed) {
          shot.landed = true;
          if (contact) impact(effect);
        }
        if (burst >= 1 || (burst >= 0 && !contact)) {
          fx.dispose();
          shots.splice(i, 1);
          continue;
        }
        const t = T.MathUtils.clamp(age / Math.max(1, flightMs), 0, 1);
        const distance = shot.path ? shot.path.move(fx.root,t)
          : start.distanceTo(fx.root.position.lerpVectors(start,end,t));
        // Anchor the slower clock at contact so rotation and smoke never jump.
        const visualTime = now - Math.max(0, sinceHit) * (1 - speed);
        fx.draw(
          spell,
          visualTime / 1000,
          0.10 + charge * 0.072,
          burst < 0 ? 'flight' : 'burst',
          Math.max(0, burst),
          distance, shot.path,
        );
      }
    },
    dispose() {
      rig?.restore();
      for (const shot of shots) shot.fx.dispose();
      shots.length = 0;
      palm.dispose();
      for (const resource of [disc, gem, shard, seal, quad, vortex, dragon, serpent, drop, splash, ring]) resource.dispose();
    },
  };
}
