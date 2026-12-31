// No frontend, execute com node tests/archery.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hooks, hero, load } from './models.mjs';
const { ARROW, arrowCount, canAim, craftArrows, BowInput, usesMagic, ELEMENTS } = await import('../src/utils/archery.ts');
const { createArcheryVisual } = await import('../src/engine/archeryVisual.ts');
const { createSpellVisual } = await import('../src/engine/spellVisual.ts');
const { findInteractTarget } = await import('../src/utils/interactTargets.ts');
const { assembleQuaterniusCharacter, getRaceUrl } = await import('../src/engine/modularCharacter.ts');
const { isAxeAttack, isBowAttack, combatArrow } = await import('../src/engine/combatWeapon.ts');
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
    assert.equal(scene.children.length, spell === 'wind' || spell === 'poison' ? 2 : 1);
    magic.step(2300, hit);
    assert.equal(hits, 1);
    assert.equal(scene.children.length, 1);
  }
  magic.dispose();
  assert.equal(scene.children.length, 0);
});

test('os cotovelos da elfa usam centros de rotação distintos no traje de corrida', async () => {
  const { visual, ctl } = await hero('elf_female');
  const arms = visual.getObjectByName('Part_Arms');
  const shader = { uniforms: {}, vertexShader: '#include <skinning_vertex>', fragmentShader: '' };
  arms.material.onBeforeCompile(shader, {});
  const { leftElbow, rightElbow } = shader.uniforms;
  assert.ok(leftElbow.value.x > 0 && rightElbow.value.x < 0);
  ctl.setWalking(true);
  ctl.setRunning(true);
  ctl.setLocomotionSpeed(4.6);
  const point = new THREE.Vector3();
  for (let frame = 0; frame < 60; frame++) {
    ctl.stepMixer(1/60);
    visual.updateMatrixWorld(true);
    for (const [side, joint] of [['l', leftElbow], ['r', rightElbow]]) {
      const bone = visual.getObjectByName('lowerarm_' + side);
      const inverse = arms.skeleton.boneInverses[arms.skeleton.bones.indexOf(bone)];
      point.copy(joint.value).applyMatrix4(arms.bindMatrix).applyMatrix4(inverse).applyMatrix4(bone.matrixWorld);
      assert.ok(point.distanceTo(bone.getWorldPosition(new THREE.Vector3())) < .0001);
    }
  }
});

test('magias têm silhuetas diferentes e partículas finitas durante o impacto', () => {
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  for (const spell of ELEMENTS) {
    magic.fire({ spell, fromX: 0, fromZ: 0, toX: 4, toZ: 3,
      arrow: { fromY: 2, toY: 0, charge: 1, contact: true, flightMs: 300 } }, 0);
    magic.step(450, () => {});
    const parts = scene.children[1].children.filter(p => p.visible);
    const shapes = parts.map(p => p.geometry.type);
    assert.equal(shapes.includes('CylinderGeometry'), spell === 'water');
    assert.equal(shapes.includes('PlaneGeometry'), spell === 'fire' || spell === 'poison');
    assert.equal(shapes.includes('IcosahedronGeometry'), spell !== 'poison');
    assert.equal(parts.some(p => p.geometry.type === 'BufferGeometry' && p.material.isMeshBasicMaterial), spell === 'wind');
    for (const part of parts) {
      if (part.isInstancedMesh) assert.ok(part.instanceMatrix.array.every(Number.isFinite));
    }
    magic.step(2300, () => assert.fail('impacto repetido'));
  }
  magic.dispose();
});

test('ao lançar, a palma se volta para a mira e os dedos abrem sem alterar a pose seguinte', async () => {
  const { body, visual, ctl } = await hero('elf_female');
  ctl.setRunning(true);
  ctl.stepMixer(.1);
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  const hand = visual.getObjectByName('hand_l');
  const saved = [];
  hand.traverse(b => saved.push([b, b.quaternion.clone()]));
  const dir = new THREE.Vector3(-.7, .4, .5).normalize();
  magic.pose('hero', visual, body.position, dir, 'fire', false, 1, 1, 0, .02, 1700);
  const normal = new THREE.Vector3(1,0,0).transformDirection(hand.matrixWorld);
  assert.ok(normal.dot(dir) > .999);
  for (const digit of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    assert.ok(visual.getObjectByName(digit + '_02_l').quaternion.angleTo(new THREE.Quaternion()) < .001);
  }
  const origin = hand.localToWorld(new THREE.Vector3(0,.085,.015)).addScaledVector(dir,.035);
  magic.fire({ spell: 'fire', attackerId: 'hero', toX: 2, toZ: 4,
    arrow: { fromY: 1, toY: 1, charge: 1, contact: true, flightMs: 300 } }, 1700);
  magic.step(1700, () => {});
  assert.ok(scene.children[1].position.distanceTo(origin) < .001);
  magic.restore(true);
  for (const [bone, q] of saved) assert.ok(bone.quaternion.equals(q));
  magic.dispose();
});

test('espíritos crescem no voo e o funil fica vertical mesmo em disparos inclinados', () => {
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  const shapes = new Set();
  for (const spell of ELEMENTS) {
    for (const distance of [.2, 8]) {
      magic.fire({ spell, fromX: 0, fromZ: 0, toX: 0, toZ: -distance,
        arrow: { fromY: 3, toY: 3 - distance*.6, charge: 1, contact: true, flightMs: 300 } }, 0);
      magic.step(200, () => {});
      const shot = scene.children[1];
      const parts = shot.children.filter(p => p.visible);
      const spirit = parts.find(p => p.geometry.attributes.mark);
      assert.equal(!!spirit, spell === 'water' || spell === 'fire');
      if (spirit) {
        shapes.add(spirit.geometry);
        assert.ok(spirit.geometry.attributes.position.array.every(Number.isFinite));
        const rings = spirit.material.uniforms.spine.value;
        assert.ok(rings.every(v => Number.isFinite(v.length())));
        const span = rings.at(-1).length()*spirit.scale.x;
        assert.ok(distance < 1 ? span < .2 : span > 2 && span < 6);
      }
      if (spell === 'wind') {
        const funnel = parts.find(p => p.geometry.type === 'BufferGeometry' && p.geometry.attributes.color);
        const rotation = funnel.getWorldQuaternion(new THREE.Quaternion());
        assert.ok(new THREE.Vector3(0,1,0).applyQuaternion(rotation).y > .999);
      }
      magic.step(2300, () => {});
      assert.equal(scene.children.length, 1);
    }
  }
  assert.equal(shapes.size, 2);
  magic.dispose();
});

test('serpente e dragão passam atrás do alvo, abrem a boca na subida e mordem em diagonal', () => {
  for (const spell of ['fire','water']) {
    const scene = new THREE.Group();
    const magic = createSpellVisual(scene);
    magic.fire({ spell, targetId: 'npc', fromX: 0, fromZ: -7, toX: 0, toZ: -.34,
      arrow: { fromY: 1, toY: 1, charge: 1, flightMs: 2500, contact: true, orbit: { x: 0, z: 0, size: 1 } } },0);
    const root = scene.children[1];
    const spirit = root.children.find(p => p.geometry.attributes.mark);
    let hits = 0, previousJaw = 0;
    const hit = () => hits++;
    const previous = new THREE.Quaternion();
    const gaze = new THREE.Vector3();
    const peak = new THREE.Vector3();
    for (let t=0; t<2500; t+=5) {
      magic.step(t,hit);
      const {x,y,z} = root.position;
      const jaw = spirit.material.uniforms.jaw.value;
      if (t) assert.ok(previous.angleTo(root.quaternion)<.5, 'virada brusca em ' + t);
      previous.copy(root.quaternion);
      gaze.set(0,0,1).applyQuaternion(root.quaternion);
      if (t<=1000) assert.equal(jaw,0);
      if (t===1000) assert.ok(z>1 && y<2, 'passou por trás antes de subir');
      if (t>1000 && t<1500) assert.ok(jaw>previousJaw && jaw<1);
      if (t>=1500 && t<=1800) {
        assert.equal(jaw,1);
        assert.ok(gaze.z<-.9 && y>3 && z>1, 'rosto virado para o jogador');
        peak.copy(root.position);
      }
      if (t===2150) {
        assert.ok(y>1 && y<peak.y && z<peak.z && z>0);
        assert.ok(Math.abs(x)<Math.abs(peak.x));
      }
      if (t===2400) assert.ok(gaze.y<-.4 && gaze.z<-.4 && jaw<1);
      previousJaw = jaw;
    }
    assert.equal(hits,0);
    magic.step(2500,hit);
    assert.equal(spirit.material.uniforms.jaw.value,0);
    assert.ok(root.position.distanceTo(new THREE.Vector3(0,1,-.34)) < .0001);
    magic.step(2550,hit);
    assert.equal(hits,1);
    magic.dispose();
  }
});

test('as voltas dos espíritos acompanham o tamanho do alvo mesmo com pouca carga', () => {
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  for (const spell of ['fire', 'water']) {
    for (const size of [.5, 2]) {
      magic.fire({ spell, targetId: 'npc', fromX: -8, fromZ: 0, toX: -.34, toZ: 0,
        arrow: { fromY: 1, toY: 1, charge: .1, flightMs: 2500, contact: true, orbit: { x: 0, z: 0, size } } },0);
      magic.step(1600, () => {});
      const spirit = scene.children[1].children.find(p => p.geometry.attributes.mark);
      const { spine, rights } = spirit.material.uniforms;
      const rings = spine.value.map(point => spirit.localToWorld(point.clone()));
      const side = spell === 'water' ? -1 : 1;
      const bends = [];
      for (const p of rings) {
        if (Math.abs(p.z) < .6) continue;
        const direction = Math.sign(p.z)*side;
        if (bends.at(-1) !== direction) bends.push(direction);
      }
      assert.deepEqual(bends, [-1,1,-1,1]);
      assert.ok(rights.value.every(r => Math.abs(r.length()-1) < .001));
      assert.ok(rings.every(p => Number.isFinite(p.length()) && p.x > -1));
      magic.step(3000, () => {});
    }
  }
  magic.dispose();
});

test('furacão cresce em voo e só o impacto do veneno revela a caveira', () => {
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  for (const spell of ELEMENTS) {
    for (const contact of [true,false]) {
      magic.fire({ spell, fromX: 0, fromZ: 0, toX: 0, toZ: -8,
        arrow: { fromY: 1, toY: 1, charge: 1, contact, flightMs: 300 } },0);
      magic.step(200, () => {});
      const shot = scene.children[1];
      const halo = shot.children.find(p => p.material.uniforms?.skull);
      assert.equal(halo.material.uniforms.skull.value,false);
      if (spell === 'wind') {
        const funnel = shot.children.find(p => p.visible && p.geometry.type === 'BufferGeometry' && p.material.vertexColors);
        shot.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(funnel);
        assert.ok(box.max.y-box.min.y>4);
        assert.ok(box.min.y>-.2 && box.min.y<.5);
      }
      magic.step(440, () => {});
      assert.equal(halo.material.uniforms.skull.value,contact && spell === 'poison');
      if (!contact) assert.equal(scene.children.length,1);
      magic.step(2300, () => {});
    }
  }
  magic.dispose();
});

test('furacão e caveira desaceleram no contato e somem sem repetir o golpe', () => {
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  for (const [spell, duration] of [['wind', 2000], ['poison', 1800]]) {
    const born = 12000, flightMs = 300, contactAt = born + flightMs;
    magic.fire({ spell, fromX: 0, fromZ: 0, toX: 3, toZ: 0,
      arrow: { fromY: 1, toY: 1, charge: 1, contact: true, flightMs } }, born);
    const shot = scene.children[1];
    const { clock, impact, skull } = shot.children.find(p => p.material.uniforms?.skull).material.uniforms;
    let hits = 0;
    const count = () => hits++;
    magic.step(contactAt - 1, count);
    assert.equal(hits, 0);
    magic.step(contactAt, count);
    assert.equal(hits, 1);
    assert.equal(clock.value, contactAt / 1000);
    assert.equal(impact.value, 0);
    magic.step(contactAt + duration/2, count);
    assert.equal(impact.value, .5);
    assert.equal(skull.value, spell === 'poison');
    const elapsed = clock.value - contactAt / 1000;
    assert.ok(elapsed > 0 && elapsed < duration / 4000);
    if (spell === 'wind') {
      const funnel = shot.children.find(p => p.visible && p.material.vertexColors);
      assert.ok(funnel.material.opacity > .6);
    }
    magic.step(contactAt + duration - 1, count);
    assert.equal(shot.parent, scene);
    magic.step(contactAt + duration, count);
    assert.equal(shot.parent, null);
    assert.equal(hits, 1);
  }
  magic.dispose();
});

test('efeitos de magia renderizam acima da água e nuvens sem serem recortados pelo fundo', () => {
  const scene = new THREE.Group();
  const magic = createSpellVisual(scene);
  magic.fire(
    {
      spell: 'fire',
      fromX: 0,
      fromZ: 0,
      toX: 4,
      toZ: 0,
      arrow: { fromY: 1.2, toY: 1.2, charge: 1, contact: true, flightMs: 250 },
    },
    1000
  );
  magic.step(1120, () => {});
  const shot = scene.children[1];
  const [core, halo, circle, sparks, ribbons, plume, swirl, crown, ripple, spirit] = shot.children;
  for (const part of [core, halo, circle, sparks, ribbons, plume, swirl, crown, ripple, spirit]) {
    assert.ok(part.renderOrder > 2, `esperava renderOrder > 2 acima de água/nuvens, veio ${part.renderOrder}`);
  }
  assert.ok(halo.renderOrder < core.renderOrder && core.renderOrder < plume.renderOrder);
  magic.dispose();
});

for (const right of [false, true]) test('tiefling guarda o arco na luta e empunha o machado da ficha, arco ' + (right ? 'direito' : 'esquerdo'), async () => {
  const race = 'tiefling_male';
  const url = getRaceUrl(race);
  const config = { race, rightHandWeapon: right ? 'bow_golden' : 'sword_iron',
    leftHandWeapon: right ? 'none' : 'bow_golden' };
  const raw = await assembleQuaterniusCharacter(await load(url), config, url, load, true, true);
  const holster = raw.userData.weaponHolster;
  const bow = raw.getObjectByName('__modular_weapon_' + (right ? 'r' : 'l'));
  const axe = raw.getObjectByName('__sheet_axe');
  const step = (mode, hidden = false) => holster.step(.016, 0, true, hidden, false, null, mode);
  step('ready');
  assert.equal(bow.parent.name, 'spine_03');
  assert.equal(axe.visible, false);
  step('axe');
  assert.equal(axe.parent.name, 'hand_r');
  assert.ok(axe.visible);
  assert.equal(bow.parent.name, 'spine_03');
  if (!right) assert.equal(raw.getObjectByName('__modular_weapon_r').visible, false);
  step('ready', true);
  assert.equal(axe.visible || bow.visible, false);
  step('ready');
  assert.ok(bow.visible);
  if (!right) assert.ok(raw.getObjectByName('__modular_weapon_r').visible);
  step(undefined);
  assert.equal(bow.parent.name, right ? 'hand_r' : 'hand_l');
});

test('ataques da ficha distinguem machado, arco e disparo sem contato', () => {
  assert.ok(isAxeAttack('Machado Grande de Batalha'));
  assert.ok(!isBowAttack('Machado Grande de Batalha'));
  assert.ok(isBowAttack('Arco Curto Sombrio'));
  const effect = { fromX: 1, fromZ: 2, toX: 1, toZ: 6 };
  const scene = new THREE.Group();
  const visual = createArcheryVisual(scene);
  const hits = [];
  for (const hit of [true, false]) {
    const shot = combatArrow({ ...effect, hit }, 1.2, .9);
    visual.fire(shot, 0, 'bow_golden');
    visual.step(500, e => hits.push(e));
  }
  assert.equal(hits.length, 1);
  assert.equal(hits[0].hit, true);
  visual.dispose();
});
