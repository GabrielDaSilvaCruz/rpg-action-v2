import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hooks, load } from './models.mjs';

const { applySkylight, cloneWithShaders, finishModel, shadeProp } =
  await import('../src/engine/surfaceFinish.ts');
const { createTerrainMask, worldTerrain } = await import('../src/engine/terrainFinish.ts');
const { enhanceDragonwildsCreatureLook } = await import('../src/engine/dragonwildsCreature.ts');
hooks.deregister();

function compile(mat) {
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  mat.onBeforeCompile(shader, {});
  return shader;
}

test('telhado, vidro e madeira usam tratamentos próprios sem modificar o GLB compartilhado', async () => {
  const url = '/models/quaternius/village/house_cottage.glb';
  const raw = await load(url);
  const a = raw.clone(),
    b = raw.clone(),
    preview = raw.clone();
  const cache = new Map();
  finishModel(a, url, true, cache);
  finishModel(b, url, true, cache);
  finishModel(preview, url, true);
  function find(root, name) {
    let match;
    root.traverse((obj) => {
      if (obj.material?.name === name) match = obj.material;
    });
    return match;
  }
  const keys = new Set();
  for (const part of ['MI_RoundTiles', 'MI_WindowGlass', 'MI_WoodTrim']) {
    const mat = find(a, part);
    assert.equal(mat, find(b, part));
    assert.notEqual(mat, find(raw, part));
    assert.notEqual(mat, find(preview, part));
    assert.equal(compile(mat).fragmentShader, compile(find(preview, part)).fragmentShader);
    keys.add(mat.customProgramCacheKey());
    const faded = cloneWithShaders(mat);
    faded.opacity = 0.1;
    assert.notEqual(mat.opacity, faded.opacity);
    assert.equal(compile(faded).fragmentShader, compile(mat).fragmentShader);
    assert.equal(faded.userData.__sharedMaterial, undefined);
  }
  assert.equal(keys.size, 3);
  assert.ok(find(a, 'MI_WindowGlass').opacity > find(raw, 'MI_WindowGlass').opacity);
});

test('espada equipada e largada mantém o mesmo acabamento e a animação do shader anterior', async () => {
  const url = '/models/quaternius/weapons/sword_iron.glb';
  const sword = await load(url);
  const equipped = [];
  sword.traverse((obj) => {
    if (!obj.isMesh) return;
    const held = obj.material.clone();
    shadeProp(held);
    equipped.push(compile(held).fragmentShader);
  });
  finishModel(sword, url, true);
  const placed = [];
  sword.traverse((obj) => {
    if (obj.isMesh) placed.push(compile(obj.material).fragmentShader);
  });
  assert.ok(new Set(placed).size >= 2);
  assert.deepEqual(placed, equipped);

  const custom = new THREE.MeshStandardMaterial();
  custom.onBeforeCompile = (shader) => {
    shader.uniforms.wind = { value: 3 };
  };
  applySkylight(custom);
  const first = compile(custom);
  applySkylight(custom);
  assert.equal(compile(custom).uniforms.wind.value, 3);
  assert.equal(compile(custom).fragmentShader, first.fragmentShader);
});

test('pintura das criaturas acompanha a posição em repouso e preserva os olhos', async () => {
  const url = '/models/quaternius/monsters/slime.glb';
  const slime = await load(url);
  finishModel(slime, url, false);
  const parts = new Map();
  slime.traverse((obj) => {
    if (obj.isMesh) parts.set(obj.material.name, compile(obj.material));
  });
  assert.match(parts.get('Body').vertexShader, /brush = position/);
  assert.match(parts.get('Body').fragmentShader, /bubbles/);
  assert.doesNotMatch(parts.get('Eyes').fragmentShader, /bubbles/);
});

test('bordas do terreno acompanham a pintura e a troca de mapa sem recriar materiais', () => {
  const mask = createTerrainMask();
  const floor = new THREE.MeshStandardMaterial();
  const grass = new THREE.Texture();
  const ground = compile(worldTerrain(floor, 'cobble', mask, grass));
  const wood = compile(worldTerrain(floor, 'wood', mask, grass));
  assert.equal(wood.uniforms.groundMask, undefined);
  mask.update(2, 2, [
    { x: 0, z: 0, terrain: 'grass' },
    { x: 1, z: 0, terrain: 'wood' },
    { x: 0, z: 1, terrain: 'sand' },
    { x: 1, z: 1, terrain: 'cobble' },
  ]);
  const texture = ground.uniforms.groundMask.value;
  assert.deepEqual([...texture.image.data], [255, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 255]);
  mask.update(2, 2, [{ x: 1, z: 1, terrain: 'snow' }]);
  assert.equal(ground.uniforms.groundMask.value, texture);
  assert.deepEqual([...texture.image.data], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0]);
  let disposed = false;
  texture.addEventListener('dispose', () => {
    disposed = true;
  });
  mask.update(3, 1, []);
  assert.ok(disposed);
  assert.deepEqual(ground.uniforms.groundSize.value.toArray(), [3, 1]);
  assert.equal(ground.uniforms.groundMask.value.image.data.length, 12);
  mask.dispose();
});

test('olhos e chifres acompanham o rosto no voo e no ataque sem duplicar o modelo', async () => {
  for (const model of ['dragon', 'bat']) {
    const url = '/models/quaternius/monsters/' + model + '.glb';
    const root = await load(url);
    const eyes = root.getObjectByName('EyeArmature');
    const face = root.getObjectByName('Face');
    const original = eyes.getWorldPosition(new THREE.Vector3());
    for (let pass = 0; pass < 2; pass++) {
      if (model === 'dragon') enhanceDragonwildsCreatureLook(root);
      finishModel(root, url, false);
    }
    assert.equal(eyes.parent, face);
    assert.ok(eyes.getWorldPosition(new THREE.Vector3()).distanceTo(original) < 0.001);
    if (model === 'dragon') {
      const crest = face.children.filter((obj) => obj.name === 'Coroa do vale');
      assert.equal(crest.length, 1);
      assert.ok(crest[0].geometry.attributes.position.array.every(Number.isFinite));
    }
    const relative = face.worldToLocal(original.clone());
    const mixer = new THREE.AnimationMixer(root);
    for (const clip of root.userData.animations) {
      mixer.stopAllAction();
      mixer.clipAction(clip).play();
      mixer.setTime(clip.duration * 0.38);
      const pos = eyes.getWorldPosition(new THREE.Vector3());
      assert.ok(face.worldToLocal(pos).distanceTo(relative) < 0.001, clip.name);
    }
  }
});
