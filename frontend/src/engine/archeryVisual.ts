import { skullRelief } from './skull';
import * as THREE from 'three';
import type { AttackEffectEvent } from '../types/vtt';
import { createGatheringRig } from './gatheringRig';

const up = new THREE.Vector3(0, 1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const v = () => new THREE.Vector3();

/** Arco recurvo. O eixo local +Z acompanha a flecha, +Y acompanha a empunhadura. */
export function createArcheryVisual(parent: THREE.Group) {
  const bow = new THREE.Group();
  parent.add(bow);
  bow.visible = false;
  const wood = new THREE.MeshStandardMaterial({ color: 0xa45a2b, roughness: 0.66 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffbe57, metalness: 0.48, roughness: 0.34 });
  const wrap = new THREE.MeshStandardMaterial({ color: 0x3d2420 });
  const string = new THREE.MeshBasicMaterial({ color: 0xffe9bb });
  const steel = new THREE.MeshStandardMaterial({ color: 0xbad2d5, metalness: 0.55, roughness: 0.28 });
  const feather = new THREE.MeshStandardMaterial({ color: 0xb7392b });
  const shaft = new THREE.MeshStandardMaterial({ color: 0xd49449 });
  const rod = new THREE.CylinderGeometry(1, 1, 1, 7);
  const broadhead = new THREE.ConeGeometry(0.027, 0.085, 4);
  const fin = new THREE.BoxGeometry(0.005, 0.025, 0.092);
  const axis = v();
  function span(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
    mesh.position.lerpVectors(a, b, 0.5);
    axis.subVectors(b, a);
    mesh.scale.set(radius, axis.length() + radius * 0.35, radius);
    mesh.quaternion.setFromUnitVectors(up, axis.normalize());
  }

  const arrow = new THREE.Group();
  const stick = new THREE.Mesh(rod, shaft);
  span(stick, v(), v().set(0, 0, 0.64), 0.009);
  const head = new THREE.Mesh(broadhead, steel);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.672;
  arrow.add(stick, head);
  for (let i = 0; i < 3; i++) {
    const vane = new THREE.Mesh(fin, i === 0 ? string : feather);
    vane.rotation.z = i * Math.PI * 2 / 3;
    vane.position.set(-Math.sin(vane.rotation.z) * 0.014, Math.cos(vane.rotation.z) * 0.014, 0.086);
    arrow.add(vane);
  }
  const skull = skullRelief();
  const rune = new THREE.MeshBasicMaterial({ color: 0x63ffcc });
  const skullArrow = arrow.clone();
  skullArrow.name = 'Flecha da Cripta';
  for (const vane of skullArrow.children.slice(2)) (vane as THREE.Mesh).material = rune;
  for (const side of [-1, 1]) {
    const face = skull.clone();
    face.scale.setScalar(0.05);
    face.rotation.y = side * Math.PI / 2;
    face.position.set(side * 0.007, 0, 0.612);
    skullArrow.add(face);
  }
  bow.add(arrow, skullArrow);
  const handle = new THREE.Mesh(rod, wrap);
  span(handle, v().set(0, -0.105, 0), v().set(0, 0.105, 0), 0.026);
  bow.add(handle);
  const limbs = [-1, 1].map(sign => {
    // y, z, recuo ao puxar, raio
    const profile = [
      [0.10, 0, 0, 0.03], [0.13, 0, 0, 0.024], [0.21, 0.018, 0.008, 0.021],
      [0.29, 0.008, 0.025, 0.019], [0.37, -0.028, 0.06, 0.017],
      [0.45, -0.078, 0.108, 0.014], [0.52, -0.12, 0.146, 0.012],
      [0.57, -0.116, 0.16, 0.009], [0.59, -0.10, 0.165, 0.009],
    ];
    const joints = profile.map(() => v());
    const parts = profile.slice(1).map((_, i) => new THREE.Mesh(rod, i === 0 || i === 6 ? gold : wood));
    const cord = new THREE.Mesh(rod, string);
    const crest = new THREE.Group();
    for (const side of [-1, 1]) {
      const face = skull.clone();
      face.scale.setScalar(0.118);
      face.rotation.y = side * Math.PI / 2;
      face.position.x = side * 0.022;
      crest.add(face);
    }
    const spikes = [0, 1, 2].map(() => new THREE.Mesh(broadhead, gold));
    crest.add(...spikes);
    bow.add(...parts, cord, crest);
    return (tension: number, nock: THREE.Vector3, ornate: boolean) => {
      crest.visible = ornate;
      profile.forEach(([y, z, bend], i) => {
        joints[i].set(0, sign * (y - bend * tension * 0.59), z - bend * tension);
        if (i) span(parts[i - 1], joints[i - 1], joints[i], profile[i - 1][3]);
      });
      if (crest.visible) {
        crest.position.copy(joints[2]);
        spikes.forEach((spike,i)=>{
          spike.position.subVectors(joints[i+3],joints[2]);
          spike.position.z += 0.031;
          spike.rotation.x = sign > 0 ? 0.65 : Math.PI - 0.65;
        });
      }
      span(cord, joints[7], nock, 0.0026);
    };
  });
  let rig: ReturnType<typeof createGatheringRig> | undefined;
  const grip = v(), pull = v(), nock = v(), anchor = v();
  const angles = new THREE.Euler(0, 0, 0, 'YXZ');
  const shots: { mesh: THREE.Group; effect: AttackEffectEvent; born: number; landed: boolean }[] = [];
  const tangent = v();
  return {
    bow,
    embedded(pitch:number, ornate:boolean) {
      const pivot = new THREE.Group();
      const shaft = (ornate ? skullArrow : arrow).clone();
      shaft.visible = true;
      shaft.position.set(0,0,-.65);
      shaft.quaternion.identity();
      shaft.scale.set(1.3,1.3,1);
      pivot.rotation.x = pitch;
      pivot.add(shaft);
      return pivot;
    },
    restore(clear = false) {
      rig?.restore();
      if (clear) rig = undefined;
      bow.visible = false;
    },
    pose(visual: THREE.Object3D | undefined, base: THREE.Vector3, direction: THREE.Vector3,
         weapon: string, crouched: boolean, scale: number, lift: number, draw: number,
         releaseAge: number, loaded: boolean) {
      if (rig?.model !== visual) rig = visual ? createGatheringRig(visual) : undefined;
      const yaw = Math.atan2(direction.x, direction.z);
      const pitch = Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1));
      const followThrough = 1 - THREE.MathUtils.smoothstep(releaseAge, 0.04, 0.38);
      const recoil = Math.exp(-releaseAge * 19) * Math.sin(releaseAge * 74);
      const tension = draw + 0.085 * recoil;
      bow.visible = true;
      bow.scale.setScalar(scale);
      const ornate = weapon === 'bow_skull';
      gold.color.setHex(ornate ? 0xdbc599 : 0xffbe57);
      wood.color.setHex(ornate ? 0x221f36 : weapon === 'bow_golden' ? 0xd5912a : weapon === 'bow_dark' ? 0x483760 :
        weapon === 'bow_recurve' ? 0x873e21 : 0xb56b37);
      bow.quaternion.setFromEuler(angles.set(-pitch + (1 - lift) * 0.65 - recoil * 0.05, yaw, 0.13));
      const lean = crouched ? -0.91 : 0.012;
      rig?.begin(yaw, lean * lift, -(0.34 + 0.32 * (draw + followThrough)) * lift,
        (-pitch + (crouched ? -0.98 : 0)) * lift);
      if (!rig?.headPosition(anchor)) {
        anchor.copy(base);
        anchor.y += (crouched ? 0.86 : 1.22) * scale;
      }
      // Ancora a corda ao lado da bochecha, mesmo com o quadril agachado.
      anchor.x += (-0.112 * Math.cos(yaw) + 0.07 * Math.sin(yaw)) * scale;
      anchor.z += (0.112 * Math.sin(yaw) + 0.07 * Math.cos(yaw)) * scale;
      anchor.y -= 0.046 * scale;
      const stretch = 0.34 + 0.08 * (draw + followThrough);
      grip.set(0.025, -0.055, stretch).applyQuaternion(bow.quaternion)
        .multiplyScalar(scale).add(anchor);
      pull.set(0, 0, stretch - 0.15 - 0.27 * draw - 0.37 * followThrough)
        .applyQuaternion(bow.quaternion).multiplyScalar(scale).add(anchor);
      if (rig) {
        rig.left(grip, lift);
        rig.right(pull, lift, 0.45 + 0.43 * (draw + followThrough));
        rig.holdTool(bow.quaternion, lift * (1 - followThrough), lift);
      }
      bow.position.copy(grip);
      bow.updateMatrixWorld();
      bow.worldToLocal(nock.copy(pull));
      if (releaseAge < 0.38 || !loaded) nock.set(-0.022, 0.055, -0.12 - recoil * 0.06);
      limbs.forEach(bend => bend(tension, nock, ornate));
      const nocked = ornate ? skullArrow : arrow;
      arrow.visible = skullArrow.visible = false;
      nocked.visible = loaded && releaseAge >= 0.38;
      nocked.position.copy(nock);
      nocked.quaternion.setFromUnitVectors(forward, axis.set(-0.022, 0.055, 0.04).sub(nock).normalize());
    },
    fire(effect: AttackEffectEvent, now: number, weapon?: string) {
      if (!effect.arrow) return;
      const mesh = (weapon === 'bow_skull' ? skullArrow : arrow).clone();
      mesh.visible = true;
      parent.add(mesh);
      shots.push({ mesh, effect, born: now, landed: false });
    },
    step(now: number, impact: (effect: AttackEffectEvent) => void) {
      for (let i = shots.length - 1; i >= 0; i--) {
        const shot = shots[i];
        const { mesh, effect } = shot;
        const { fromY, toY, arc, flightMs, contact } = effect.arrow!;
        const age = now - shot.born;
        const t = THREE.MathUtils.clamp(age / flightMs, 0, 1);
        const dx = effect.toX - effect.fromX, dz = effect.toZ - effect.fromZ;
        tangent.set(dx, toY - fromY + arc * (1 - 2 * t), dz).normalize();
        mesh.quaternion.setFromUnitVectors(forward, tangent);
        mesh.position.set(effect.fromX + dx * t, fromY + (toY - fromY) * t + arc * t * (1 - t), effect.fromZ + dz * t)
          .addScaledVector(tangent, -0.68 * t);
        if (contact && t >= 1 && !shot.landed) {
          shot.landed = true;
          impact(effect);
        }
        if (age >= flightMs + (!contact || effect.wildlifeHit ? 0 : effect.targetId ? 90 : 120)) {
          parent.remove(mesh);
          shots.splice(i, 1);
        }
      }
    },
    dispose() {
      rig?.restore();
      for (const shot of shots) parent.remove(shot.mesh);
      parent.remove(bow);
      skull.geometry.dispose();
      skull.material.dispose();
      for (const resource of [rune, rod, broadhead, fin, wood, wrap, gold, string, steel, shaft, feather]) resource.dispose();
    },
  };
}
