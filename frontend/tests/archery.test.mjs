// No frontend, execute com node tests/archery.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hooks, hero } from './models.mjs';
const { ARROW, arrowCount, canAim, craftArrows, BowInput, usesMagic, ELEMENTS } = await import('../src/utils/archery.ts');
const { createArcheryVisual } = await import('../src/engine/archeryVisual.ts');
const { createSpellVisual } = await import('../src/engine/spellVisual.ts');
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

test('os cinco arcos funcionam em qualquer mão e a caça abatida pode ser coletada', () => {
  const actor = { id: 'a', sceneId: 'forest', x: 0, z: 0, hp: 10, pose: 'crouching' };
  for (const id of ['bow_wooden', 'bow_recurve', 'bow_golden', 'bow_dark', 'bow_skull']) {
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

test('o arco da cripta preserva a caveira na flecha em voo sem mudar outros disparos', () => {
  const scene = new THREE.Group();
  const archery = createArcheryVisual(scene);
  const pose = id => archery.pose(undefined, new THREE.Vector3(), new THREE.Vector3(0,0,1),
    id, false, 1, 1, 1, 1, true);
  const effect = { fromX: 0, fromZ: 0, toX: 0, toZ: 8,
    arrow: { fromY: 1, toY: 1, arc: 1, charge: 1, contact: false, flightMs: 400 } };
  pose('bow_skull');
  const loaded = archery.bow.getObjectByName('Flecha da Cripta');
  assert.ok(loaded.visible && loaded.getObjectByName('Caveira'));
  archery.fire(effect, 0, 'bow_skull');
  pose('bow_wooden');
  assert.equal(loaded.visible, false);
  archery.fire(effect, 10, 'bow_wooden');
  assert.ok(scene.children[1].getObjectByName('Caveira'));
  assert.equal(scene.children[2].getObjectByName('Caveira'), undefined);
  archery.step(420, () => assert.fail('não houve contato'));
  assert.equal(scene.children.length, 1);
  archery.dispose();
});

test('magos podem mirar sem munição, e o arco equipado tem prioridade', () => {
  const actor = { hp: 15, sheet: { classOrRole: 'Mago' }, inventory: [] };
  assert.ok(usesMagic(actor) && canAim(actor));
  assert.ok(!canAim({ ...actor, pose: 'sitting' }));
  assert.ok(!canAim({ ...actor, activityTarget: 'mining' }));
  assert.ok(!usesMagic({ ...actor, modularEquipment: { leftHandWeapon: 'bow_skull' } }));
  assert.ok(!canAim({ hp: 15, sheet: { classOrRole: 'Guerreiro' } }));
  for (const modularEquipment of [{ regalia: 'bone' }, { regalia: 'crimson' },
    { rightHandWeapon: 'staff_ruby' }, { rightHandWeapon: 'staff_astral' }]) {
    assert.ok(canAim({ hp: 15, modularEquipment }));
  }
});

test('os quatro feitiços acompanham a mão, restauram a pose e terminam no ponto do servidor', async () => {
  const { body, visual, ctl } = await hero('human_male');
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  body.position.set(5, .4, 3);
  body.rotation.y = .87;
  const dir = new THREE.Vector3(0, .23, 1).applyQuaternion(body.quaternion).normalize();
  const hand = visual.getObjectByName('hand_l');
  for (const spell of ELEMENTS) {
    ctl.setCrouching(spell === 'water');
    for (let i = 0; i < 50; i++) ctl.stepMixer(1/60);
    const rest = hand.getWorldPosition(new THREE.Vector3());
    magic.pose('hero', visual, body.position, dir, spell, spell === 'water', 1, 1, 1, 1, 1300);
    const grip = hand.localToWorld(new THREE.Vector3(0,.085,.015));
    assert.ok(Math.abs(grip.distanceTo(magic.palm.position) - .13) < .01);
    const event = { spell, attackerId: 'hero', fromX: 5, fromZ: 3, toX: 10, toZ: 8,
      arrow: { fromY: 1.6, toY: 1.3, charge: 1, arc: 0, contact: true, flightMs: 300 } };
    magic.fire(event, 0);
    magic.restore(true);
    assert.ok(hand.getWorldPosition(new THREE.Vector3()).distanceTo(rest) < 1e-6);
    const projectile = scene.children[1];
    let hits = 0;
    const hit = () => hits++;
    magic.step(150, hit);
    assert.ok(projectile.position.distanceTo(magic.palm.position.clone().lerp(new THREE.Vector3(10,1.3,8),.5)) < .001);
    assert.equal(hits, 0);
    magic.step(300, hit);
    assert.ok(projectile.position.distanceTo(new THREE.Vector3(10,1.3,8)) < .001);
    magic.step(800, hit);
    assert.equal(hits, 1);
    assert.equal(scene.children.length, 1);
  }
  magic.dispose();
  assert.equal(scene.children.length, 0);
});
