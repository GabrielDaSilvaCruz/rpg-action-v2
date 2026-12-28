import assert from 'node:assert/strict';
import test from 'node:test';
import { access } from 'node:fs/promises';
import * as THREE from 'three';
import { hooks, load, normalizeAndDimensionModel } from './models.mjs';

const { assembleQuaterniusCharacter, getRaceUrl, QUATERNIUS_PRESETS, RELIC_WEAPONS } =
  await import('../src/engine/modularCharacter.ts');
const { CURATED_3D_CATALOG } = await import('../src/utils/assetCatalog.ts');
const { arrowCount } = await import('../src/utils/archery.ts');
hooks.deregister();

test('relíquias têm miniaturas, malhas válidas e itens coletáveis compatíveis com o inventário', async () => {
  const arrow = CURATED_3D_CATALOG.find(item => item.id === 'q-item-arrow-skull');
  assert.equal(arrowCount([{ name: arrow.name, ...arrow.pickupItem, quantity: 1 }]), 1);
  for (const gear of [...RELIC_WEAPONS, { url: arrow.url, icon: '/ui/relics/arrow_skull.webp' }]) {
    const item = CURATED_3D_CATALOG.find(entry => entry.url === gear.url);
    assert.equal(item.pickupItem.weaponId, gear.id);
    const box = new THREE.Box3().setFromObject(await load(item.pickupItem.modelUrl));
    assert.ok(!box.isEmpty() && Number.isFinite(box.getSize(new THREE.Vector3()).length()));
    await access(new URL('../public' + gear.icon, import.meta.url));
  }
});

test('kits completos preservam o personagem, ocultam a trança sob o elmo e mantêm a arma escolhida', async () => {
  const { config } = QUATERNIUS_PRESETS.find(preset => preset.id === 'quaternius-wraith');
  const url = getRaceUrl(config.race);
  const base = await load(url);
  for (const style of ['sun', 'skull', 'frost']) {
    const item = CURATED_3D_CATALOG.find(item => item.id === 'q-item-armor-' + style);
    await load(item.url);
    const dressed = { ...config, ...item.pickupItem.armorPatch };
    assert.equal(dressed.race, config.race);
    assert.equal(dressed.hair, config.hair);
    assert.equal(dressed.leftHandWeapon, config.leftHandWeapon);
    const raw = await assembleQuaterniusCharacter(base, dressed, url, load);
    assert.equal(raw.getObjectByName('Trança'), undefined);
    assert.equal(raw.getObjectByName('Elmo').parent.name, 'Head');
    assert.equal(raw.getObjectByName('Base_Hands').visible, true);
  }
});

for (const name of ['astral', 'crimson', 'bone', 'obsidian', 'eclipse', 'sun', 'skull', 'frost', 'wraith']) {
  test(`Traje ${name} acompanha o esqueleto e mantém a arma equipada`, async () => {
    const id = 'quaternius-' + name;
    const { config } = QUATERNIUS_PRESETS.find(preset => preset.id === id);
    const url = getRaceUrl(config.race);
    const raw = await assembleQuaterniusCharacter(await load(url), config, url, load);
    const { normalizedRoot } = normalizeAndDimensionModel(raw, {
      footprint: 1, scaleMultiplier: 1, showBase: false, finish: 'original',
    });
    if (name === 'sun' || name === 'skull') {
      assert.equal(raw.getObjectByName('Base_Hands').visible, false);
      assert.equal(raw.getObjectByName('Part_Arms').visible, true);
    }
    const panels = raw.getObjectByName('Abas');
    assert.equal(panels.skeleton, raw.getObjectByName('Base_Legs').skeleton);
    assert.equal(raw.getObjectByName('Gorjal').parent.name, 'spine_03');
    for (const [side, weapon] of [['r', config.rightHandWeapon], ['l', config.leftHandWeapon]]) {
      if (weapon && weapon !== 'none') assert.equal(raw.getObjectByName('__modular_weapon_' + side).parent.name, 'spine_03');
    }
    if (config.adornment) {
      const part = name === 'astral' || name === 'crimson' ? 'Chapéu' : 'Elmo';
      assert.equal(raw.getObjectByName(part).parent.name, 'Head');
    }
    const ctl = normalizedRoot.userData.animControl;
    ctl.setWalking(true);
    const point = new THREE.Vector3();
    const before = panels.getVertexPosition(80, point).clone();
    for (let i = 0; i < 18; i++) ctl.stepMixer(1 / 60);
    normalizedRoot.updateMatrixWorld(true);
    panels.getVertexPosition(80, point);
    assert.ok(before.distanceTo(point) > 0.001);
    assert.ok(ctl.playEmote('roll'));
    for (let i = 0; i < 22; i++) ctl.stepMixer(1 / 60);
    normalizedRoot.updateMatrixWorld(true);
    for (let i = 0; i < panels.geometry.attributes.position.count; i += 17) {
      assert.ok(Number.isFinite(panels.getVertexPosition(i, point).length()));
    }
    await access(new URL('../public/ui/heroes/' + id + '.webp', import.meta.url));
  });
}

test('top, short e trança podem ser combinados com peças tradicionais sem alterar o modelo original', async () => {
  const { config } = QUATERNIUS_PRESETS.find(preset => preset.id === 'quaternius-jade');
  const url = getRaceUrl(config.race);
  const base = await load(url);
  const assemble = patch => assembleQuaterniusCharacter(base, { ...config, ...patch }, url, load);
  const short = await assemble({});
  const pants = await assemble({ legs: 'ranger' });
  const tunic = await assemble({ torso: 'peasant', arms: 'peasant' });
  assert.equal(short.getObjectByName('Trança').parent.name, 'Head');
  assert.equal(short.getObjectByName('Corrente').parent.name, 'pelvis');
  assert.equal(short.getObjectByName('Base_Torso').visible, true);
  assert.equal(short.getObjectByName('Base_Legs').visible, true);
  assert.equal(pants.getObjectByName('Base_Legs').visible, false);
  assert.equal(pants.getObjectByName('Part_Legs').visible, true);
  assert.equal(tunic.getObjectByName('Base_Torso').visible, false);
  assert.equal(tunic.getObjectByName('Part_Body').visible, true);
  assert.equal(base.getObjectByName('Corrente'), undefined);
  // All three panels use the same bind-pose coordinates and independent material variants.
  const shader = mesh => {
    const src = { ...THREE.ShaderLib.standard, uniforms: {} };
    mesh.material.onBeforeCompile(src);
    return src;
  };
  const body = shader(short.getObjectByName('Base_Torso'));
  const legs = shader(short.getObjectByName('Base_Legs'));
  assert.equal(body.uniforms.topDye.value.getHexString(), config.tunicTint.slice(1));
  assert.equal(body.uniforms.legDye.value.getHexString(), legs.uniforms.legDye.value.getHexString());
  assert.notEqual(body.fragmentShader, shader(pants.getObjectByName('Base_Torso')).fragmentShader);
  await access(new URL('../public/ui/heroes/quaternius-jade.webp', import.meta.url));
});
