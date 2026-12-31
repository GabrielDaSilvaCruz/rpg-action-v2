import assert from 'node:assert/strict';
import test from 'node:test';
import { access } from 'node:fs/promises';
import * as THREE from 'three';
import { hooks, hero, load, normalizeAndDimensionModel } from './models.mjs';

const { assembleQuaterniusCharacter, getRaceUrl, QUATERNIUS_PRESETS, QUATERNIUS_WEAPONS, RELIC_WEAPONS } =
  await import('../src/engine/modularCharacter.ts');
const { CURATED_3D_CATALOG, getCatalogPreviewUrl } = await import('../src/utils/assetCatalog.ts');
const { arrowCount } = await import('../src/utils/archery.ts');
const { equipOutfit } = await import('../src/engine/capeCatalog.ts');
const { summerOutfits, canWearOutfit } = await import('../src/engine/outfits.ts');
const { LINEAGES } = await import('../src/engine/heroLineages.ts');
hooks.deregister();

test('todas as armas modulares possuem prévia de imagem válida em public/', async () => {
  assert.ok(QUATERNIUS_WEAPONS.length >= 37);
  for (const weapon of QUATERNIUS_WEAPONS) {
    assert.ok(weapon.icon && weapon.icon.endsWith('.webp'), `arma sem ícone: ${weapon.id}`);
    await access(new URL('../public' + weapon.icon, import.meta.url));
  }
});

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
  for (const style of ['sun', 'skull', 'frost', 'obsidian', 'eclipse']) {
    const item = CURATED_3D_CATALOG.find(item => item.id === 'q-item-armor-' + style);
    await load(item.url);
    assert.equal(item.previewUrl, '/ui/armor/' + style + '.webp');
    await access(new URL('../public' + item.previewUrl, import.meta.url));
    const dressed = equipOutfit(config, item.pickupItem.armorPatch);
    assert.equal(dressed.capeStyle, 'skull');
    const crimson = equipOutfit(dressed, {capeStyle:'crimson'});
    assert.equal(crimson.regalia, style);
    assert.equal(equipOutfit(crimson, item.pickupItem.armorPatch).capeStyle, 'crimson');
    assert.equal(equipOutfit({capeStyle:'none'}, item.pickupItem.armorPatch).capeStyle, 'none');
    assert.equal(dressed.race, config.race);
    assert.equal(dressed.hair, config.hair);
    assert.equal(dressed.leftHandWeapon, config.leftHandWeapon);
    const raw = await assembleQuaterniusCharacter(base, dressed, url, load);
    const chest = raw.getObjectByName('Gorjal');
    assert.equal(chest.skeleton, raw.getObjectByName('Base_Torso').skeleton);
    assert.equal(raw.getObjectByName('Part_Body').visible, false);
    assert.equal(raw.getObjectByName('Ombreira esquerda').parent.name, 'upperarm_l');
    assert.equal(raw.getObjectByName('Ombreira direita').parent.name, 'upperarm_r');
    if (style !== 'obsidian') {
      assert.equal(raw.getObjectByName('Part_Kneepads'), undefined);
      for (const side of ['l','r']) {
        assert.ok(raw.getObjectByName('calf_' + side).getObjectByName('Greva'));
        assert.ok(raw.getObjectByName('lowerarm_' + side).getObjectByName('Braçal'));
      }
    }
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
    if (config.arms === 'ranger') {
      assert.equal(raw.getObjectByName('Base_Hands').visible, true);
      assert.equal(raw.getObjectByName('Part_Arms').visible, true);
    }
    const panels = raw.getObjectByName('Abas');
    assert.equal(panels.skeleton, raw.getObjectByName('Base_Legs').skeleton);
    assert.equal(raw.getObjectByName('Gorjal').parent.name, 'spine_03');
    for (const [side, weapon] of [['r', config.rightHandWeapon], ['l', config.leftHandWeapon]]) {
      if (weapon && weapon !== 'none') assert.equal(raw.getObjectByName('__modular_weapon_' + side).parent.name, 'spine_03');
    }
    if (config.adornment === 'none') {
      assert.equal(raw.getObjectByName('Elmo'), undefined);
      assert.equal(raw.getObjectByName('Base_Head').visible, true);
    } else if (config.adornment) {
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

test('gola do mago acompanha a nuca na corrida e na cambalhota sem duplicar o esqueleto', async () => {
  const { config } = QUATERNIUS_PRESETS.find(p => p.id === 'quaternius-astral');
  const url = getRaceUrl(config.race);
  const raw = await assembleQuaterniusCharacter(await load(url), config, url, load);
  const neck = raw.getObjectByName('neck_01');
  const collar = raw.getObjectByName('Gorjal');
  const skeleton = raw.getObjectByName('Base_Head').skeleton;
  raw.traverseVisible(mesh => {
    if (mesh.isSkinnedMesh) assert.equal(mesh.skeleton === skeleton, true, mesh.name);
  });
  const p = collar.geometry.attributes.position;
  let back = 0;
  for (let i = 1; i < p.count; i++) {
    if (p.getY(i) > 0.1 && p.getZ(i) < p.getZ(back)) back = i;
  }
  assert.ok(p.getY(back) > 0.1);
  raw.updateMatrixWorld(true);
  const anchor = neck.worldToLocal(new THREE.Vector3().fromBufferAttribute(p, back).applyMatrix4(collar.bindMatrix));
  const { normalizedRoot } = normalizeAndDimensionModel(raw, {
    footprint: 1, scaleMultiplier: 1, showBase: false, finish: 'original',
  });
  const ctl = normalizedRoot.userData.animControl;
  ctl.setWalking(true);
  ctl.setRunning(true);
  ctl.setLocomotionSpeed(5);
  const v = new THREE.Vector3();
  for (let frame = 0; frame < 100; frame++) {
    if (frame === 50) assert.ok(ctl.playEmote('roll'));
    ctl.stepMixer(1 / 60);
    ctl.applyProceduralLayer?.(1 / 60);
    normalizedRoot.updateMatrixWorld(true);
    collar.getVertexPosition(back, v).applyMatrix4(collar.matrixWorld);
    assert.ok(neck.worldToLocal(v).distanceTo(anchor) < 0.0001, 'quadro ' + frame);
  }
});

test('aba do chapéu não salta ao acelerar, virar, frear e retomar a corrida', async () => {
  const { config } = QUATERNIUS_PRESETS.find(p => p.id === 'quaternius-astral');
  const url = getRaceUrl(config.race);
  const base = await load(url);
  const raw = await assembleQuaterniusCharacter(base, config, url, load);
  const { normalizedRoot } = normalizeAndDimensionModel(raw, {
    footprint: 1, scaleMultiplier: 1, showBase: false, finish: 'original',
  });
  const ctl = normalizedRoot.userData.animControl;
  const hat = raw.getObjectByName('Chapéu');
  const face = raw.getObjectByName('Base_Head');
  const p = face.geometry.attributes.position;
  let crown = 0;
  for (let i = 1; i < p.count; i++) {
    if (p.getY(i) > p.getY(crown)) crown = i;
  }
  const prev = new THREE.Vector3();
  const anchor = new THREE.Vector3();
  const tip = new THREE.Vector3();
  const scalp = new THREE.Vector3();
  const dt = 1 / 60;
  let speed = 0;
  let running = false;
  for (let frame = 0; frame < 480; frame++) {
    const target = frame < 30 ? 0 : frame < 150 ? 2.35 : frame < 300 ? 4.6 :
      frame < 360 ? 2.35 : frame < 400 ? 0 : 4.6;
    speed = THREE.MathUtils.damp(speed, target, 10, dt);
    running = speed > (running ? 2.8 : 3.5);
    ctl.setWalking(target > 0);
    ctl.setRunning(running);
    ctl.setLocomotionSpeed(speed);
    ctl.setTurnRate(frame >= 220 && frame < 270 ? 3 : 0);
    ctl.stepMixer(dt);
    ctl.applyProceduralLayer(dt);
    normalizedRoot.updateMatrixWorld(true);
    hat.localToWorld(tip.set(0, 0.14, -0.3));
    hat.worldToLocal(face.getVertexPosition(crown, scalp).applyMatrix4(face.matrixWorld));
    if (!frame) anchor.copy(scalp);
    else {
      assert.ok(scalp.distanceTo(anchor) < 0.0001, 'chapéu solto no quadro ' + frame);
      assert.ok(tip.distanceTo(prev) < 0.035, 'salto na troca de marcha no quadro ' + frame);
    }
    prev.copy(tip);
  }
});

test('as luvas ranger deixam as dez pontas visíveis sem duplicar a palma', async () => {
  for (const race of ['human_male', 'elf_female']) {
    const { visual } = await hero(race, 'ranger');
    const hands = visual.getObjectByName('Base_Hands');
    assert.ok(hands.visible);
    const { index, attributes } = hands.geometry;
    const joints = new Set();
    // Um vértice da borda pode seguir a palma, mas nenhuma face inteira.
    for (let i = 0; i < index.count; i += 3) {
      const face = [i, i+1, i+2].map(j => hands.skeleton.bones[attributes.skinIndex.getX(index.getX(j))].name);
      assert.ok(!face.every(name => name.startsWith('hand_')));
      face.forEach(name => joints.add(name));
    }
    for (const side of ['l', 'r']) {
      for (const digit of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
        assert.ok(joints.has(digit + '_03_' + side), race + ' ' + digit + ' ' + side);
      }
    }
  }
});

test('cabelo e couro cabeludo seguem a cabeça ao inclinar a mira sem alterar o modelo original', async () => {
  for (const race of ['tiefling_male', 'tiefling_female']) {
    const url = getRaceUrl(race);
    const base = await load(url);
    const original = base.getObjectByName('Base_Head').geometry;
    const raw = await assembleQuaterniusCharacter(base, { race, hair: 'hair_parted', torso: 'ranger' }, url, load);
    const face = raw.getObjectByName('Base_Head');
    const hair = raw.getObjectByName('Hair_SimpleParted');
    const head = raw.getObjectByName('Head');
    assert.notEqual(face.geometry, original);
    assert.equal(face.skeleton, hair.skeleton);
    const p = face.geometry.attributes.position;
    const samples = [];
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) < -.06 && p.getY(i) > (race === 'tiefling_male' ? 1.66 : 1.62)) samples.push(i);
    }
    assert.ok(samples.length > 10);
    const local = i => head.worldToLocal(face.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(face.matrixWorld));
    raw.updateMatrixWorld(true);
    const rest = samples.map(local);
    for (const pitch of [-.82, 0, .74]) {
      head.rotation.x = pitch;
      raw.updateMatrixWorld(true);
      samples.forEach((i, j) => assert.ok(local(i).distanceTo(rest[j]) < .00001));
    }
  }
});

test('oito capas independentes com prévia, inventário e animação de caminhada', async () => {
  const entries = CURATED_3D_CATALOG.filter(item => item.id.startsWith('q-item-cape-'));
  assert.equal(entries.length, 8);
  const race = 'elf_female', url = getRaceUrl(race);
  const source = await load(url);
  for (const entry of entries) {
    const patch = entry.pickupItem.armorPatch;
    assert.deepEqual(Object.keys(patch), ['capeStyle']);
    await access(new URL('../public' + entry.previewUrl, import.meta.url));
    const raw = await assembleQuaterniusCharacter(source, { race, ...patch }, url, load);
    const cape = raw.getObjectByName('Capa');
    assert.equal(raw.getObjectByName('Abas'), undefined);
    assert.equal(cape.skeleton, raw.getObjectByName('Base_Legs').skeleton);
    const {normalizedRoot} = normalizeAndDimensionModel(raw, {
      footprint: 1, scaleMultiplier: 1, showBase: false, finish: 'original',
    });
    const ctl = normalizedRoot.userData.animControl;
    const before = cape.getVertexPosition(0, new THREE.Vector3());
    ctl.setWalking(true);
    for (let frame=0; frame<18; frame++) ctl.stepMixer(1/60);
    normalizedRoot.updateMatrixWorld(true);
    assert.ok(cape.getVertexPosition(0, new THREE.Vector3()).distanceTo(before) > .001);
  }
});

test('armadura antiga conserva capa, permite trocar a cor e tirar só a capa', async () => {
  const config = QUATERNIUS_PRESETS.find(p => p.id === 'quaternius-sun').config;
  const url = getRaceUrl(config.race), base = await load(url);
  const dress = patch => assembleQuaterniusCharacter(base, {...config, ...patch}, url, load);
  const old = await dress({});
  const other = await dress({capeStyle:'crimson'});
  const noCape = await dress({capeStyle:'none'});
  assert.notEqual(old.getObjectByName('Capa').geometry, other.getObjectByName('Capa').geometry);
  assert.equal(noCape.getObjectByName('Capa'), undefined);
  for (const key of ['Abas','Gorjal','Elmo']) {
    assert.equal(noCape.getObjectByName(key).geometry, old.getObjectByName(key).geometry);
  }
});

test('ajustes de porte preservam as mãos e não alteram outros heróis', async () => {
  for (const race of ['elf_female','human_male']) {
    const url = getRaceUrl(race), source = await load(url);
    const dress = patch => assembleQuaterniusCharacter(source, {
      race, physique:'bold', torso:'ranger', legs:'ranger', arms:'ranger', ...patch,
    }, url, load);
    const original = await dress({});
    const positions = (model, part) => model.getObjectByName(part).geometry.attributes.position.array;
    const before = positions(original, 'Part_Body').slice();
    const changed = await dress({chestFit:1, hipFit:1, armFit:1});
    for(const part of ['Part_Body',race==='elf_female'?'Part_Legs':'Part_Arms']) {
      assert.notDeepEqual(positions(changed, part), positions(original, part));
      assert.ok(positions(changed, part).every(Number.isFinite));
    }
    assert.deepEqual(positions(original, 'Part_Body'), before);
    assert.deepEqual(positions(original, 'Base_Hands'),positions(changed, 'Base_Hands'));
  }
});

test('cada herói do catálogo tem prévia, equipamento próprio e pose animada', async () => {
  const seen = new Set();
  for (const {id,config} of QUATERNIUS_PRESETS) {
    assert.ok(!seen.has(id));
    seen.add(id);
    assert.ok(config.physique, id);
    assert.deepEqual(CURATED_3D_CATALOG.find(item => item.id === id)?.modularEquipment, config);
    await access(new URL('../public/ui/heroes/' + id + '.webp', import.meta.url));
    const url = getRaceUrl(config.race);
    const raw = await assembleQuaterniusCharacter(await load(url), config, url, load);
    const {normalizedRoot} = normalizeAndDimensionModel(raw, {
      footprint: 1, scaleMultiplier: 1, showBase: false, finish: 'original',
    });
    const ctl = normalizedRoot.userData.animControl;
    ctl.setWalking(true);
    for (let i=0; i<8; i++) ctl.stepMixer(1/30);
    normalizedRoot.updateMatrixWorld(true);
    const head = raw.getObjectByName('Head').getWorldPosition(new THREE.Vector3());
    assert.ok(Number.isFinite(head.length()), id);
  }
});

test('trajes curtos preservam armas e capa em todas as linhagens femininas', async () => {
  for (const {id} of LINEAGES) {
    const race = id + '_female', url = getRaceUrl(race);
    const base = await load(url);
    for (const outfit of summerOutfits) {
      const entry = CURATED_3D_CATALOG.find(item => item.id === 'q-item-outfit-' + outfit.id);
      await access(new URL('../public' + entry.previewUrl, import.meta.url));
      const patch = entry.pickupItem.armorPatch;
      assert.ok(canWearOutfit(race, patch));
      assert.ok(!canWearOutfit(id + '_male', patch));
      const original = { race, rightHandWeapon: 'sword_iron', capeStyle:'astral', physique:'bold', hipFit:1, chestFit:1 };
      const config = equipOutfit(original, patch);
      assert.equal(config.capeStyle, 'astral');
      assert.equal(config.rightHandWeapon, 'sword_iron');
      const raw = await assembleQuaterniusCharacter(base, config, url, load);
      assert.ok(raw.getObjectByName('Capa'));
      const torso = raw.getObjectByName('Base_Torso');
      const shader = {...THREE.ShaderLib.standard, uniforms: {}};
      torso.material.onBeforeCompile(shader);
      assert.equal(shader.uniforms.cut.value, {lace:0,wrap:1,vest:2}[patch.bodice]);
      const skirt = raw.getObjectByName('Abas');
      assert.equal(Boolean(skirt), patch.skirt !== 'none');
      if (skirt) assert.equal(skirt.skeleton, torso.skeleton);
      assert.ok(torso.visible && raw.getObjectByName('Base_Legs').visible);
      const { normalizedRoot } = normalizeAndDimensionModel(raw, {
        footprint:1, scaleMultiplier:1, showBase:false, finish:'original',
      });
      const ctl = normalizedRoot.userData.animControl;
      ctl.setWalking(true);
      ctl.setRunning(true);
      for (let i=0; i<12; i++) ctl.stepMixer(1/30);
      normalizedRoot.updateMatrixWorld(true);
      for (const mesh of [torso, skirt, raw.getObjectByName('Capa')].filter(Boolean)) {
        for (let i=0; i<mesh.geometry.attributes.position.count; i+=47) {
          assert.ok(Number.isFinite(mesh.getVertexPosition(i, new THREE.Vector3()).length()), race + outfit.name);
        }
      }
    }
  }
});

test('todos os itens e personagens do catálogo 3D possuem imagem de preview .webp válida em public/', async () => {
  assert.ok(CURATED_3D_CATALOG.length >= 179);
  const heroes = CURATED_3D_CATALOG.filter((item) => item.category === 'character');
  assert.equal(heroes.length, QUATERNIUS_PRESETS.length, 'todos os personagens pré-definidos devem permanecer no catálogo');
  for (const heroItem of heroes) {
    const url = getCatalogPreviewUrl(heroItem);
    assert.equal(url, `/ui/heroes/${heroItem.id}.webp`);
    await access(new URL('../public' + url, import.meta.url));
  }
  for (const item of CURATED_3D_CATALOG) {
    const preview = getCatalogPreviewUrl(item);
    assert.ok(preview && preview.startsWith('/ui/') && preview.endsWith('.webp'), `item sem preview válida: ${item.id}`);
    await access(new URL('../public' + preview, import.meta.url));
  }
});
