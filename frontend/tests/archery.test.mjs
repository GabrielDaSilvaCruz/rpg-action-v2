// No frontend, execute com node tests/archery.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hooks, hero } from './models.mjs';
const { ARROW, arrowCount, canAim, craftArrows, BowInput } = await import('../src/utils/archery.ts');
const { createArcheryVisual } = await import('../src/engine/archeryVisual.ts');
const { findInteractTarget } = await import('../src/utils/interactTargets.ts');
hooks.deregister();

test('a receita exige ambos os materiais e junta as flechas sem alterar o inventário original', () => {
  const items = [
    { id: 'plank', kind: 'misc', name: 'Tábua de Madeira', quantity: 1 },
    { id: 'ore', kind: 'misc', name: 'Minério de Ferro', quantity: 3 },
    { ...ARROW, id: 'arrows', quantity: 2 },
  ];
  assert.equal(craftArrows(items.slice(0, 1)), null);
  assert.equal(craftArrows(items.slice(1)), null);
  const after = craftArrows(items);
  assert.equal(arrowCount(items), 2);
  assert.equal(arrowCount(after), 14);
  assert.deepEqual(after.map(i => [i.id, i.quantity]), [['ore', 2], ['arrows', 14]]);
  assert.equal(craftArrows(after), null);
});

test('segurar, cancelar e soltar não disparam em duplicidade nem sem flechas', () => {
  const bow = new BowInput();
  bow.begin('hero', 'forest', false, 0);
  bow.pull(100, 2);
  assert.equal(bow.charge(550), 0.5);
  bow.cancel();
  assert.equal(bow.release(650, 2), null);
  bow.begin('hero', 'forest', true, 700);
  bow.pull(710, 0);
  assert.equal(bow.release(720, 0), null);
  bow.pull(740, 2);
  assert.equal(bow.release(1750, 2), 1);
  assert.equal(bow.release(1760, 2), null);
  bow.pull(1900, 1);
  assert.equal(bow.release(2000, 1), null);
  bow.pull(2500, 1);
  assert.equal(bow.release(2950, 1), 0.5);
});

test('os quatro arcos funcionam em qualquer mão e a caça abatida pode ser coletada', () => {
  const actor = { id: 'a', sceneId: 'forest', x: 0, z: 0, hp: 10, pose: 'crouching' };
  for (const id of ['bow_wooden', 'bow_recurve', 'bow_golden', 'bow_dark']) {
    for (const hand of ['leftHandWeapon', 'rightHandWeapon']) {
      const hero = { ...actor, modularEquipment: { [hand]: id } };
      assert.ok(canAim(hero));
      assert.ok(!canAim({ ...hero, pose: 'sitting' }));
      assert.ok(!canAim({ ...hero, pose: 'lying' }));
    }
  }
  const prey = { ...actor, id: 'prey', x: 1, hp: 0, dead: true, sheet: { isMonster: true } };
  assert.equal(findInteractTarget({ actor, prey }, actor, 'forest')?.kind, 'skin');
  prey.carcassHarvested = true;
  assert.notEqual(findInteractTarget({ actor, prey }, actor, 'forest')?.kind, 'skin');
});

test('a trajetória usa o arco do servidor, acerta uma única vez e libera o projétil', () => {
  const parent = new THREE.Group();
  const animation = createArcheryVisual(parent);
  const effect = { fromX: 0, fromZ: 0, toX: 0, toZ: 8, targetId: 'prey',
    arrow: { fromY: 1, toY: 1, arc: 1, charge: 1, contact: true, flightMs: 400 } };
  let impacts = 0;
  const hit = () => impacts++;
  animation.fire(effect, 0);
  animation.step(200, hit);
  assert.equal(parent.children[1].position.y, 1.25);
  assert.equal(impacts, 0);
  animation.step(400, hit);
  animation.step(520, hit);
  assert.equal(impacts, 1);
  assert.equal(parent.children.length, 1);
  animation.fire({ ...effect, targetId: undefined, arrow: { ...effect.arrow, contact: false } }, 520);
  animation.step(930, hit);
  assert.equal(impacts, 1);
  assert.equal(parent.children.length, 1);
  animation.dispose();
  assert.equal(parent.children.length, 0);
});

for (const race of ['human_male', 'elf_female', 'dwarf_male']) {
  test(race + ' mantém a corda junto à bochecha, agachado e em pé, e restaura a pose', async () => {
    const { body, visual, ctl } = await hero(race);
    const parent = new THREE.Group();
    const animation = createArcheryVisual(parent);
    body.position.set(7, 1.2, 5);
    body.rotation.y = 1.23;
    visual.position.y = -0.085;
    const dir = new THREE.Vector3(0, -0.08, 1).applyQuaternion(body.quaternion).normalize();
    for (const crouch of [false, true]) {
      ctl.setCrouching(crouch);
      for (let f = 0; f < 90; f++) ctl.stepMixer(1 / 60);
      const head = visual.getObjectByName('Head');
      const hand = visual.getObjectByName('hand_r');
      const grip = visual.getObjectByName('hand_l');
      const rest = hand.getWorldPosition(new THREE.Vector3());
      const pose = (charge, age) => {
        animation.restore();
        animation.pose(visual, body.position, dir, 'bow_recurve', crouch, 1, 1, charge, age, true);
      };
      pose(0, 1);
      const start = hand.getWorldPosition(new THREE.Vector3());
      pose(1, 1);
      const end = hand.getWorldPosition(new THREE.Vector3());
      assert.ok(start.distanceTo(end) > 0.13);
      assert.ok(end.distanceTo(head.getWorldPosition(new THREE.Vector3())) < 0.24);
      assert.ok(grip.getWorldPosition(new THREE.Vector3()).distanceTo(animation.bow.position) < 0.12);
      pose(0, 0.07);
      assert.ok(animation.bow.position.toArray().every(Number.isFinite));
      animation.restore();
      assert.ok(rest.distanceTo(hand.getWorldPosition(new THREE.Vector3())) < 1e-5);
    }
    animation.dispose();
  });
}
