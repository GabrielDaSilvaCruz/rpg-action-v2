import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { hooks } from './models.mjs';

const { roastProgress, ROAST_MS, startRoast, finishRoast } = await import('../src/utils/cooking.ts');
const { fish } = await import('../src/engine/wildlifeModels.ts');
const { createTerrainProp } = await import('../src/engine/proceduralModels.ts');
const { buildMapPreset } = await import('../src/utils/mapPresets.ts');
hooks.deregister();

const raw = name => ({ id: name, name, kind: 'misc', quantity: 1 });
const actor = {
  inventory: [raw('Carne Crua'), raw('Carne de Ave'), raw('Truta Dourada'), raw('Pena de Ave')],
  adventureProgress: { huntingXp: 40, craftingXp: 70 },
  survival: { hunger: 20, hydration: 98, energy: 87 },
};
const time = 1000;
const ready = time + ROAST_MS;

test('assar reserva uma porção, persiste sem o painel e concede XP uma única vez', () => {
  assert.equal(startRoast(actor, 'fire', 'Carne Assada', time), undefined);
  assert.equal(startRoast(actor, 'fire', 'Pena de Ave', time), undefined);
  assert.equal(startRoast(actor, 'fire', 'Carpa Koi', time), undefined);
  const cooking = JSON.parse(JSON.stringify({ ...actor, ...startRoast(actor, 'fire', 'Carne Crua', time) }));
  assert.equal(cooking.roast.stationId, 'fire');
  assert.equal(cooking.inventory.length, 3);
  assert.equal(actor.inventory.length, 4);
  assert.equal(startRoast(cooking, 'other', 'Carne de Ave', time), undefined);
  assert.equal(roastProgress(cooking.roast, 0), 0);
  assert.equal(finishRoast(cooking, true, ready - 1), undefined);
  cooking.inventory.push(raw('Carne Assada'));
  const served = { ...cooking, ...finishRoast(cooking, false, ready) };
  assert.equal(served.inventory.at(-1).quantity, 2);
  assert.equal(served.survival.hunger, 19);
  assert.deepEqual(served.adventureProgress, { huntingXp: 40, craftingXp: 85 });
  assert.equal(served.roast, null);
  assert.equal(finishRoast(served, true, ready + 10), undefined);
});

test('comer no espeto usa as necessidades atuais e não duplica a refeição', () => {
  for (const [name, hunger, hydration] of [['Truta Dourada', 59, 100], ['Carne de Ave', 67, 98]]) {
    const cooking = { ...actor, ...startRoast(actor, 'fire', name, time) };
    const patch = finishRoast(cooking, true, ready + 30000);
    assert.equal(patch.inventory, undefined);
    assert.equal(patch.actionAnim.kind, 'consume');
    assert.equal(patch.survival.hunger, hunger);
    assert.equal(patch.survival.hydration, hydration);
    assert.equal(patch.survival.energy, 85);
    cooking.survival.hunger = 95;
    assert.equal(finishRoast(cooking, true, ready).survival.hunger, 100);
  }
});

const textures = { stoneMap: new T.Texture(), woodMap: new T.Texture() };
test('fogueiras da vila usam o espeto e braseiros decorativos mantêm a forma original', () => {
  const minis = Object.values(buildMapPreset('vila_arne').miniatures);
  assert.ok(minis.some(m => m.remoteUrl === 'proc:campfire' && m.adventureStation?.kind === 'campfire'));
  assert.ok(minis.some(m => m.remoteUrl === 'proc:brazier' && !m.adventureStation));
  for (const kind of ['brazier', 'fireplace']) {
    const { spit } = createTerrainProp(kind, textures);
    assert.equal(spit.rack.visible, false);
    spit.update({ ingredient: 'Carne de Ave', startedAt: time }, time);
    assert.equal(spit.rack.visible, true);
    spit.update(undefined, ready);
    assert.equal(spit.rack.visible, false);
  }
});

test('ave, carne e todas as espécies de peixe giram, douram e saem do espeto', () => {
  const { group, spit, flameMesh } = createTerrainProp('campfire', textures);
  assert.ok(flameMesh);
  for (const ingredient of ['Carne de Ave', 'Carne Crua', ...fish.map(([name]) => name)]) {
    const roast = { ingredient, startedAt: time };
    spit.update(roast, time);
    const item = group.getObjectByName(ingredient);
    const colors = item.geometry.attributes.color.array;
    const before = colors.slice();
    assert.ok(item.geometry.attributes.position.array.every(Number.isFinite));
    spit.update(roast, time + ROAST_MS / 8);
    assert.ok(Math.abs(spit.spindle.rotation.x - Math.PI / 2) < .001);
    spit.update(roast, ready);
    assert.ok(colors.every(Number.isFinite));
    assert.ok(colors.some((c, i) => Math.abs(c - before[i]) > .05));
    spit.update(undefined, ready);
    assert.equal(group.getObjectByName(ingredient), undefined);
  }
});
