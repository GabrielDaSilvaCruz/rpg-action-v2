// No frontend, execute com node tests/restPose.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hooks, hero, normalizeAndDimensionModel, load } from './models.mjs';
const { createBedMotion } = await import('../src/engine/bedPose.ts');
const { alignSeat, restoreRestPose, restSurface } = await import('../src/engine/restPose.ts');
const { computeSeatPlacement, computeBedPlacement } = await import('../src/utils/interactTargets.ts');
hooks.deregister();

async function furniture(name, footprint, scaleMultiplier) {
  const group = new THREE.Group();
  group.position.set(4, 1.2, 7);
  group.rotation.y = 1.13;
  const raw = await load('/models/quaternius/props/' + name + '.glb');
  const { normalizedRoot: animVisual } = normalizeAndDimensionModel(raw, {
    footprint, scaleMultiplier, isPropOnly: true, finish: 'original',
  });
  group.add(animVisual);
  return { group, animVisual, data: { id: name, name, x: 4, z: 7, rotationY: group.rotation.y } };
}

const near = (a, b, tolerance = 0.001) => assert.ok(Math.abs(a - b) < tolerance, a + ' ≠ ' + b);
const position = (model, bone) => model.getObjectByName(bone).getWorldPosition(new THREE.Vector3());

function bottom(visual, names, radius = Infinity) {
  visual.updateMatrixWorld(true);
  const hip = position(visual, 'pelvis');
  const v = new THREE.Vector3();
  let y = Infinity;
  visual.traverseVisible(mesh => {
    if (!mesh.isSkinnedMesh || !names.test(mesh.name)) return;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (Math.hypot(v.x - hip.x, v.z - hip.z) <= radius) y = Math.min(y, v.y);
    }
  });
  return y;
}

test('ignora a caixa de clique durante o carregamento e mede novamente ao trocar o modelo', async () => {
  const { group, animVisual } = await furniture('chair', 1, 0.72);
  group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1)));
  assert.equal(restSurface({ group }), undefined);
  near(restSurface({ group, animVisual }).height, 0.4204);
  group.remove(animVisual);
  const stool = await furniture('stool', 0.5, 0.9);
  group.add(stool.animVisual);
  near(restSurface({ group, animVisual: stool.animVisual }).height, 0.5175);
});

test('o NPC entra pelo lado de onde veio e usa a vaga reservada na cama de casal', async () => {
  const bed = await furniture('bed', 2, 0.9);
  bed.data.name = 'Cama de casal';
  const body = new THREE.Group();
  body.position.copy(bed.group.localToWorld(new THREE.Vector3(-0.9, 0, 0)));
  body.rotation.y = bed.data.rotationY + Math.PI / 2;
  const actor = computeBedPlacement(bed.data, 1, 2);
  const motion = createBedMotion(body, bed.data, actor);
  motion.move(bed, actor, true, 0.8);
  near(body.rotation.y, bed.data.rotationY - Math.PI / 2);
  motion.move(bed, actor, true, 1.5);
  near(bed.group.worldToLocal(body.position.clone()).x, 0.3);
});

for (const [race, outfit, place] of [
  ['human_male', 'ranger', 0], ['human_female', 'ranger', 1],
  ['halfling_female', 'peasant', 1], ['dwarf_male', 'peasant', 0],
  ['orc_male', 'ranger', 1], ['elf_female', 'ranger', 0],
]) {
  test(race + ' senta, levanta e deita com os móveis girados', async () => {
    const { body, visual, ctl } = await hero(race, outfit);
    const dt = 1 / 60;
    for (const seat of [
      await furniture('chair', 1, 0.72),
      await furniture('bench', 1, 0.9),
      await furniture('stool', 0.5, 0.9),
    ]) {
      const bench = seat.data.name === 'bench';
      const slot = bench ? place : 0;
      const target = computeSeatPlacement({ rotationY: 0 }, seat.data, slot, bench ? 2 : 1);
      body.position.set(target.x, 1.2, target.z);
      body.rotation.y = target.rotationY;
      ctl.setSitting(true);
      for (let i = 0; i < 110; i++) {
        restoreRestPose(visual);
        ctl.stepMixer(dt);
        alignSeat(body, visual, seat, seat.data, slot, -0.085, ctl.getSitEnterProgress());
      }
      const hip = seat.group.worldToLocal(position(visual, 'pelvis'));
      near(hip.x, bench ? (slot ? 0.34 : -0.34) : 0);
      near(hip.z, seat.data.name === 'chair' ? 0.045 : 0);
      const surface = { chair: 0.4204, bench: 0.181, stool: 0.5175 }[seat.data.name];
      near(bottom(visual, /Part_(Legs|Body)/, 0.16) - 1.2, surface, 0.02);
      assert.ok(bottom(visual, /Part_Boots/) >= 1.19);
      ctl.setSitting(false);
      for (let i = 0; i < 70; i++) {
        restoreRestPose(visual);
        ctl.stepMixer(dt);
        alignSeat(body, visual, seat, seat.data, slot, -0.085, 1 - ctl.getSitExitProgress());
      }
      near(visual.position.y, -0.085);
    }

    const bed = await furniture('bed', 2, 0.9);
    const side = place ? 1 : -1;
    const actor = { ...computeBedPlacement(bed.data), restingSide: side };
    const floor = bed.group.localToWorld(new THREE.Vector3(side * 0.84, 0, 0));
    body.position.copy(floor);
    body.rotation.y = bed.data.rotationY + side * Math.PI / 2;
    const exit = { x: floor.x, z: floor.z, rotationY: body.rotation.y };
    const motion = createBedMotion(body, bed.data, actor);
    ctl.setLying(true);
    for (const lying of [true, false]) {
      for (let i = 0; i < 150; i++) {
        restoreRestPose(visual);
        motion.move(bed, lying ? actor : exit, lying, dt);
        ctl.setBedProgress(motion.progress);
        ctl.stepMixer(dt);
        motion.align(visual, bed, -0.085, true, true);
        if (lying && i === 50) {
          const hip = bed.group.worldToLocal(position(visual, 'pelvis'));
          assert.ok(hip.x * side > 0.4 && hip.x * side < 0.55);
        }
      }
      if (lying) {
        near(bed.group.worldToLocal(position(visual, 'pelvis')).x, 0);
        near(bed.group.worldToLocal(position(visual, 'Head')).z, -0.619);
        near(bottom(visual, /Part_(Body|Legs)/) - 1.2, 0.4261, 0.015);
        near(bottom(visual, /Base_Head/) - 1.2, 0.57, 0.03);
      } else {
        near(body.position.distanceTo(floor), 0);
        near(visual.position.y, -0.085);
      }
    }
  });
}
