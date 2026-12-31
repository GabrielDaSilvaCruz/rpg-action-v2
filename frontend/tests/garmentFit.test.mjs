import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { hooks, load, normalizeAndDimensionModel } from './models.mjs';

const { assembleQuaterniusCharacter, getRaceUrl } = await import('../src/engine/modularCharacter.ts');
const { createGatheringRig } = await import('../src/engine/gatheringRig.ts');
hooks.deregister();

const assets = new Map();
function asset(url) {
  if (!assets.has(url)) assets.set(url, load(url));
  return assets.get(url);
}

async function dress(race, options) {
  const url = getRaceUrl(race);
  return assembleQuaterniusCharacter(await asset(url), {
    race, physique: 'bold', armFit: 1, chestFit: 1, torso: 'ranger', arms: 'none',
    tunicTint: '#177363', hair: 'none', belts: true, ...options,
  }, url, asset);
}

const point = new T.Vector3();
const vertexKey = (attr, i) => point.fromBufferAttribute(attr, i).toArray().map(x => x.toFixed(5)).join();

test('o colete cobre a emenda dos braços grandes ao segurar a vara de pesca', async () => {
  for (const race of ['human_male','elf_male','orc_male']) {
    const source = await asset(getRaceUrl(race));
    const skin = source.getObjectByName('Base_Torso').geometry.attributes.position;
    const seam = new Set(Array.from({length: skin.count}, (_, i) => vertexKey(skin, i)));
    const original = source.getObjectByName('Base_Arms').geometry.attributes.position;
    const raw = await dress(race);
    const { normalizedRoot: model } = normalizeAndDimensionModel(raw, {
      footprint: 1, scaleMultiplier: 1, showBase: false, finish: 'original',
    });
    for (let i = 0; i < 12; i++) model.userData.animControl.stepMixer(1/60);
    model.updateMatrixWorld(true);
    const rig = createGatheringRig(model);
    const scale = model.userData.normalizedHeight / 1.38;
    rig.begin(0, .22, .12, .22);
    rig.right(new T.Vector3(-.12,.88,.39).multiplyScalar(scale), 1);
    rig.left(new T.Vector3(.02,.86,.49).multiplyScalar(scale), 1);
    rig.holdTool(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),1.09),1,.5);
    model.updateMatrixWorld(true);
    const arms = model.getObjectByName('Base_Arms'), coat = model.getObjectByName('Part_Body');
    const camera = model.getObjectByName('spine_03').getWorldPosition(new T.Vector3())
      .addScaledVector(new T.Vector3(-.45,.29,-.89), 1.64*scale);
    const ray = new T.Raycaster();
    let count = 0;
    for (let i = 0; i < original.count; i++) {
      if (!seam.has(vertexKey(original, i))) continue;
      count++;
      const delta = arms.getVertexPosition(i, point).applyMatrix4(arms.matrixWorld).sub(camera);
      ray.far = delta.length();
      ray.set(camera, delta.normalize());
      assert.ok(ray.intersectObject(coat, false).length, race + ' expôs a emenda no vértice ' + i);
    }
    assert.ok(count > 30);
    rig.restore();
  }
});

test('trocar de túnica mantém o punho e não altera o corpo original nem o de outro jogador', async () => {
  const race = 'human_male';
  const src = (await asset(getRaceUrl(race))).getObjectByName('Base_Arms').geometry;
  const before = src.attributes.position.array.slice();
  const outfit = async options => (await dress(race, options)).getObjectByName('Base_Arms').geometry;
  const bare = await outfit({ torso: 'none' });
  const vest = await outfit({});
  const tunic = await outfit({ torso: 'peasant' });
  assert.notEqual(vest, bare);
  assert.notEqual(tunic, vest);
  assert.equal(vest, await outfit({ tunicTint: '#7f324a' }));
  assert.deepEqual(src.attributes.position.array, before);
  for (const arms of [bare, vest, tunic]) {
    const { position, normal } = arms.attributes;
    assert.ok(normal.array.every(Number.isFinite));
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(src.attributes.position.getX(i)) < .674) continue;
      assert.equal(vertexKey(position, i), vertexKey(src.attributes.position, i));
    }
  }
});

test('os acabamentos acompanham o tecido e preservam a tintura nos diferentes portes', async () => {
  for (const race of ['human_male', 'human_female']) {
    for (const torso of ['ranger', 'peasant']) {
      const original = await dress(race, { torso, physique: 'original', armFit: 0, chestFit: 0 });
      const fitted = await dress(race, { torso, arms: 'peasant', metallicArmor: true });
      const coat = fitted.getObjectByName('Part_Body');
      const { position, pattern } = coat.geometry.attributes;
      assert.equal(pattern.count, position.count);
      assert.deepEqual(pattern.array, original.getObjectByName('Part_Body').geometry.attributes.pattern.array);
      assert.ok(position.array.every(Number.isFinite));
      const shader = { ...T.ShaderLib.standard, uniforms: {} };
      coat.material.onBeforeCompile(shader);
      assert.equal(shader.uniforms.heroDye.value.getHexString(), '177363');
      assert.equal(shader.uniforms.trimColor.value.getHexString(), 'c1d4dc');
      assert.match(shader.vertexShader, /sewn = pattern/);
    }
  }
});
