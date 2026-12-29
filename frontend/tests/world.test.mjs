import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeIO, getBounds } from '@gltf-transform/core';
import * as THREE from 'three';
import { hooks } from './models.mjs';

const { worldAssetPath, worldTextures } = await import('../src/engine/worldAssets.ts');
const { createTerrainProp, disposeTerrainProp } = await import('../src/engine/proceduralModels.ts');
const { buildGroveTree, buildHorizon, buildRidgePine, buildWildflowers } = await import('../src/engine/landscape.ts');
hooks.deregister();

const root = fileURLToPath(new URL('../public', import.meta.url));
const village = '/models/quaternius/village/';
if (!existsSync(root + worldAssetPath(village + 'house_tavern.glb'))) {
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/prepare-world.mjs', import.meta.url))]);
}

test('somente o cenário local usa derivados, preservando URLs de fichas, uploads e exportações', () => {
  assert.equal(worldAssetPath(village + 'house_tavern.glb'), '/world/village-house_tavern.gltf');
  for (const url of ['/uploads/chair.glb', '/catalog-assets/hero.glb', '/models/quaternius/characters/mage.glb',
    'https://example.com' + village + 'house_tavern.glb', village + '../hero.glb']) {
    assert.equal(worldAssetPath(url), undefined);
  }
});

test('o cenário mantém todos os recursos e ocupa menos da metade do tamanho original', () => {
  const packed = new Set();
  let original = 0;
  for (const folder of ['nature', 'props', 'village', 'dungeon']) {
    const dir = '/models/quaternius/' + folder + '/';
    for (const file of readdirSync(root + dir).filter(f => f.endsWith('.glb'))) {
      original += statSync(root + dir + file).size;
      const target = root + worldAssetPath(dir + file);
      packed.add(target);
      const model = JSON.parse(readFileSync(target));
      for (const { uri } of [...model.buffers, ...(model.images ?? [])]) {
        assert.match(uri, /^(atlas-)?[a-f0-9]{24}\.(bin|png|jpg)$/);
        packed.add(root + '/world/' + uri);
      }
    }
  }
  const size = [...packed].reduce((sum, path) => sum + statSync(path).size, 0);
  assert.ok(size < original / 2);
});

test('casas preservam dimensões, pivôs das portas e telhados independentes', async () => {
  const io = new NodeIO();
  const interactive = root => root.listNodes()
    .filter(n => /^(piv_)?(Roof_|Prop_Chimney|Door_1_Round)/i.test(n.getName()))
    .map(n => [n.getName(), n.getWorldMatrix()]).sort();
  const draws = root => root.listNodes().reduce((sum, n) => sum + (n.getMesh()?.listPrimitives().length ?? 0), 0);
  for (const file of readdirSync(root + village).filter(f => f.startsWith('house_') && f.endsWith('.glb'))) {
    const src = (await io.read(root + village + file)).getRoot();
    const dst = (await io.read(root + worldAssetPath(village + file))).getRoot();
    assert.ok(interactive(src).length > 0);
    assert.deepEqual(interactive(dst), interactive(src), file);
    const a = getBounds(src.listScenes()[0]), b = getBounds(dst.listScenes()[0]);
    for (const edge of ['min', 'max']) {
      a[edge].forEach((value, i) => assert.ok(Math.abs(value - b[edge][i]) < 0.0001, file));
    }
    assert.ok(draws(dst) < draws(src), file);
  }
});

test('texturas são decodificadas uma vez e liberadas na saída da cena', async () => {
  const json = JSON.parse(readFileSync(root + '/world/props-chair.gltf'));
  let loads = 0;
  const parser = { json, options: { path: '/world/' }, loadTexture: async () => {
    loads++;
    return new THREE.Texture();
  }};
  const [a, b] = await Promise.all([worldTextures(parser).loadTexture(0), worldTextures(parser).loadTexture(0)]);
  assert.equal(a, b);
  assert.equal(loads, 1);
  a.dispose();
  const c = await worldTextures(parser).loadTexture(0);
  assert.notEqual(c, a);
  c.dispose();
  assert.equal(loads, 2);
  assert.equal(worldTextures({ ...parser, options: { path: '/uploads/' } }).loadTexture, undefined);
});

test('objetos continuam independentes, com chamas animadas e peças agrupadas', () => {
  const maps = { stoneMap: new THREE.Texture(), woodMap: new THREE.Texture() };
  const reeds = createTerrainProp('reeds', maps);
  assert.equal(reeds.group.children.length, 4);
  const a = createTerrainProp('brazier', maps);
  const b = createTerrainProp('brazier', maps);
  a.group.position.x = 10;
  assert.equal(b.group.position.x, 0);
  assert.ok(b.pointLight?.isPointLight);
  const flames = b.flameMesh.children.find(m => m.isInstancedMesh);
  assert.equal(flames.count, 4);
  assert.equal(flames.castShadow, false);
  let released = false;
  flames.geometry.addEventListener('dispose', () => { released = true; });
  disposeTerrainProp(a.group);
  assert.equal(released, false);
  disposeTerrainProp(b.group);
  disposeTerrainProp(reeds.group);
});

test('flores têm cores e pesos de vento para cada vértice', () => {
  const { position, color, aTip, normal } = buildWildflowers().attributes;
  for (const attribute of [color, aTip, normal]) {
    assert.equal(attribute.count, position.count);
    assert.ok(attribute.array.every(Number.isFinite));
  }
});

test('pinheiros distantes e formações costeiras mantêm o horizonte leve e estável', () => {
  const pine = buildRidgePine();
  assert.ok(pine.index.count < buildGroveTree(true).index.count / 5);
  const coast = (x, z) => x > 10 && z === 31;
  const valley = buildHorizon(32, 32, 0, 'starry', 'vale', coast);
  const again = buildHorizon(32, 32, 0, 'starry', 'vale', coast);
  assert.deepEqual(valley.trees, again.trees);
  assert.deepEqual(valley.bluffs.attributes.position.array, again.bluffs.attributes.position.array);
  assert.ok(valley.trees.every(t => t.x < -0.5 || t.z < -0.5 || t.x > 31.5 || t.z > 31.5));
});
