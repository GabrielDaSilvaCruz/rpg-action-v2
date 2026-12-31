import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { hooks } from './models.mjs';

const {
  getContinuousCollisionPenetration,
  computeDepenetrationStep,
  getMiniCollisionDimensions,
  getRotatedCollisionDimensions,
  hasMiniCollision,
} = await import('../src/utils/collision.ts');
const {
  StaticPropBatcher,
  computeWorldBoxFromLocalBounds,
  setStaticSubtreeFrozen,
} = await import('../src/engine/propBatcher.ts');
const { findInteractTarget } = await import('../src/utils/interactTargets.ts');
const { normalizeAndDimensionModel } = await import('../src/engine/modelNormalizer.ts');
const { createContactShadow } = await import('../src/engine/proceduralModels.ts');
hooks.deregister();

function makeMini(id, overrides = {}) {
  return {
    id,
    name: id,
    x: 0,
    z: 0,
    rotationY: 0,
    footprint: 1,
    scaleMultiplier: 1,
    color: '#ffffff',
    finish: 'original',
    format: 'glb',
    fixZUp: false,
    showBase: false,
    isPropOnly: true,
    collision: true,
    sceneId: 'scene-test',
    ...overrides,
  };
}

// Implementação referência por força bruta para validar 100% de equivalência com a grade espacial
function bruteForcePenetration(state, mini, x, z) {
  const { width, depth } = getMiniCollisionDimensions(mini);
  const playerRadius = Math.max(0.26, Math.min(width, depth) * 0.28);
  const cols = state.cols || 20;
  const rows = state.rows || 20;
  let maxPen = 0;

  if (x < -0.32) maxPen = Math.max(maxPen, -0.32 - x);
  if (x > cols - 0.68) maxPen = Math.max(maxPen, x - (cols - 0.68));
  if (z < -0.32) maxPen = Math.max(maxPen, -0.32 - z);
  if (z > rows - 0.68) maxPen = Math.max(maxPen, z - (rows - 0.68));

  for (const obsKey in state.miniatures) {
    const obstacle = state.miniatures[obsKey];
    if (!obstacle || obstacle.id === mini.id) continue;
    if (Math.abs(x - obstacle.x) > 5.5 || Math.abs(z - obstacle.z) > 5.5) continue;
    if (mini.restingOnId && mini.restingOnId === obstacle.id) continue;

    const sig = `${obstacle.assetId || ''} ${obstacle.remoteUrl || ''}`.toLowerCase();
    const isArch =
      obstacle.isPropOnly &&
      obstacle.collision === false &&
      (sig.includes('wall_arch') ||
        sig.includes('wall_plaster_door') ||
        sig.includes('dungeon/arch') ||
        sig.includes('q-home-wall-arch') ||
        sig.includes('q-home-wall-door') ||
        sig.includes('q-dungeon-arch'));

    if (isArch) {
      const rot = Number.isFinite(obstacle.rotationY) ? obstacle.rotationY : 0;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const pillarRot = getRotatedCollisionDimensions(0.38, 0.48, rot);
      const pHalfW = pillarRot.width / 2;
      const pHalfD = pillarRot.depth / 2;
      for (const side of [-0.82, 0.82]) {
        const px = obstacle.x + side * cosR;
        const pz = obstacle.z - side * sinR;
        const penX = pHalfW + playerRadius - Math.abs(x - px);
        const penZ = pHalfD + playerRadius - Math.abs(z - pz);
        if (penX > 0 && penZ > 0) {
          maxPen = Math.max(maxPen, Math.min(penX, penZ));
        }
      }
      continue;
    }

    if (!hasMiniCollision(obstacle) && (obstacle.isPropOnly || !hasMiniCollision(mini))) continue;
    const obsDim = getMiniCollisionDimensions(obstacle);
    const obsRot = obstacle.isPropOnly
      ? getRotatedCollisionDimensions(obsDim.width, obsDim.depth, obstacle.rotationY)
      : {
          width: Math.min(obsDim.width, obsDim.depth) * 0.62,
          depth: Math.min(obsDim.width, obsDim.depth) * 0.62,
        };
    const penX = obsRot.width / 2 + playerRadius - Math.abs(x - obstacle.x);
    const penZ = obsRot.depth / 2 + playerRadius - Math.abs(z - obstacle.z);
    if (penX > 0 && penZ > 0) {
      maxPen = Math.max(maxPen, Math.min(penX, penZ));
    }
  }
  return maxPen;
}

test('grade espacial de colisão coincide exatamente com força bruta em cenário com 450 objetos', () => {
  const miniatures = {};
  const player = makeMini('hero', {
    isPropOnly: false,
    x: 16,
    z: 16,
    footprint: 1,
  });
  miniatures[player.id] = player;

  // Popula 420 props variados (paredes rotacionadas, casas largas, arcos/portas, minérios e itens)
  for (let i = 0; i < 420; i += 1) {
    const gx = (i * 7.3) % 31;
    const gz = (i * 11.1) % 31;
    const rotY = ((i % 8) * Math.PI) / 4;
    if (i % 19 === 0) {
      miniatures[`arch-${i}`] = makeMini(`arch-${i}`, {
        x: gx,
        z: gz,
        rotationY: rotY,
        collision: false,
        assetId: 'cat:q-home-wall-arch',
      });
    } else if (i % 23 === 0) {
      miniatures[`ore-${i}`] = makeMini(`ore-${i}`, {
        x: gx,
        z: gz,
        adventureStation: { kind: 'mining', respawnsAt: Date.now() + 60_000 },
      });
    } else if (i % 17 === 0) {
      miniatures[`house-${i}`] = makeMini(`house-${i}`, {
        x: gx,
        z: gz,
        rotationY: rotY,
        footprint: 4,
        collisionWidth: 3.6,
        collisionDepth: 2.8,
      });
    } else {
      miniatures[`prop-${i}`] = makeMini(`prop-${i}`, {
        x: gx,
        z: gz,
        rotationY: rotY,
        collisionWidth: 0.6 + (i % 4) * 0.45,
        collisionDepth: 0.5 + (i % 3) * 0.5,
        collision: i % 11 !== 0,
      });
    }
  }

  // 25 NPCs móveis espalhados
  for (let i = 0; i < 25; i += 1) {
    miniatures[`npc-${i}`] = makeMini(`npc-${i}`, {
      isPropOnly: false,
      x: (i * 3.7) % 30,
      z: (i * 5.3) % 30,
      footprint: i % 5 === 0 ? 2 : 1,
    });
  }

  const state = { cols: 32, rows: 32, tiles: {}, miniatures };

  // Valida 300 pontos aleatórios determinísticos
  for (let s = 0; s < 300; s += 1) {
    const px = ((s * 1.93) % 33) - 0.5;
    const pz = ((s * 2.71) % 33) - 0.5;
    const expected = bruteForcePenetration(state, player, px, pz);
    const actual = getContinuousCollisionPenetration(state, player, px, pz);
    assert.ok(
      Math.abs(expected - actual) < 1e-9,
      `divergência em (${px.toFixed(2)}, ${pz.toFixed(2)}): esperado ${expected}, obtido ${actual}`
    );
  }

  // Valida posição ao vivo de NPCs móveis (livePositions) sem recriar state.miniatures
  const live = new Map([['npc-0', { x: 16.05, z: 16.05 }]]);
  const penWithLive = getContinuousCollisionPenetration(state, player, 16, 16, live);
  assert.ok(penWithLive > 0.2, 'deve detectar colisão com posição ao vivo do NPC');

  // Valida computeDepenetrationStep com livePositions
  const escape = computeDepenetrationStep(state, player, 16, 16, 0.22, live);
  assert.ok(escape !== null);

  // Microbenchmark: 2000 consultas em cenário com 446 objetos deve levar apenas poucos milissegundos
  const t0 = performance.now();
  let sum = 0;
  for (let i = 0; i < 2000; i += 1) {
    sum += getContinuousCollisionPenetration(state, player, (i * 0.37) % 31, (i * 0.53) % 31);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(Number.isFinite(sum));
  assert.ok(elapsedMs < 350, `2000 consultas espaciais demoraram ${elapsedMs.toFixed(1)}ms`);
});

test('StaticPropBatcher agrupa props repetidos por bloco, reduz draw calls e preserva raycast', () => {
  const batcher = new StaticPropBatcher(12);
  const sharedGeo = new THREE.BoxGeometry(1, 2, 1);
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0x88aa55 });
  const uniqueGeo = new THREE.SphereGeometry(0.5, 8, 8);
  const uniqueMat = new THREE.MeshStandardMaterial({ color: 0xcc4444 });

  const candidates = [];
  const groups = [];

  // 18 árvores repetidas no bloco (0,0) e 6 no bloco (1,0)
  for (let i = 0; i < 24; i += 1) {
    const group = new THREE.Group();
    const visual = new THREE.Group();
    const mesh = new THREE.Mesh(sharedGeo, sharedMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    visual.add(mesh);
    group.add(visual);
    group.position.set(i < 18 ? (i % 6) * 1.5 : 14 + (i - 18) * 1.5, 0, Math.floor(i / 6) * 1.5);
    group.rotation.y = i * 0.3;
    candidates.push({ id: `tree-${i}`, group, visual });
    groups.push({ group, mesh });
  }

  // 1 prop único (não deve ser agrupado)
  const soloGroup = new THREE.Group();
  const soloVisual = new THREE.Group();
  const soloMesh = new THREE.Mesh(uniqueGeo, uniqueMat);
  soloVisual.add(soloMesh);
  soloGroup.add(soloVisual);
  soloGroup.position.set(2, 0, 2);
  candidates.push({ id: 'solo', group: soloGroup, visual: soloVisual });

  const stats = batcher.rebuild(candidates);
  assert.equal(stats.batchCount, 2, 'esperava 2 blocos espaciais (12x12) de InstancedMesh');
  assert.equal(stats.batchedMeshCount, 24);
  assert.equal(stats.batchedPropCount, 24);
  assert.equal(stats.savedDrawCalls, 22);
  assert.equal(batcher.isPropBatched('tree-0'), true);
  assert.equal(batcher.isPropBatched('solo'), false);
  assert.equal(soloMesh.visible, true, 'prop único permanece visível diretamente');
  assert.equal(groups[0].mesh.visible, false, 'malha original agrupada fica oculta no render pass');

  // Raycaster continua acertando a malha original mesmo com visible=false
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  const hits = ray.intersectObject(groups[0].group, true);
  assert.ok(hits.length > 0, 'Raycaster deve continuar acertando props agrupados');

  // Limpar restaura 100% da visibilidade original
  batcher.clear();
  assert.equal(groups[0].mesh.visible, true);
  assert.equal(batcher.getStats().batchCount, 0);

  sharedGeo.dispose();
  sharedMat.dispose();
  uniqueGeo.dispose();
  uniqueMat.dispose();
});

test('computeWorldBoxFromLocalBounds coincide com Box3.setFromObject em qualquer rotação Y', () => {
  const geo = new THREE.BoxGeometry(2.2, 1.8, 0.9);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  // Desloca localmente (ex.: modelo assimétrico com base em y=0)
  mesh.position.set(0.15, 0.9, -0.1);
  const group = new THREE.Group();
  group.add(mesh);

  const localBounds = {
    minX: -1.1 + 0.15,
    minY: 0,
    minZ: -0.45 - 0.1,
    maxX: 1.1 + 0.15,
    maxY: 1.8,
    maxZ: 0.45 - 0.1,
  };

  const out = new THREE.Box3();
  for (const angle of [0, Math.PI / 6, Math.PI / 2, 1.9, Math.PI, -0.75]) {
    group.position.set(5.4, 0.35, 11.2);
    group.rotation.y = angle;
    group.updateMatrixWorld(true);

    const exact = new THREE.Box3().setFromObject(group);
    computeWorldBoxFromLocalBounds(localBounds, 5.4, 0.35, 11.2, angle, out);

    assert.ok(Math.abs(out.min.x - exact.min.x) < 1e-5);
    assert.ok(Math.abs(out.min.y - exact.min.y) < 1e-5);
    assert.ok(Math.abs(out.min.z - exact.min.z) < 1e-5);
    assert.ok(Math.abs(out.max.x - exact.max.x) < 1e-5);
    assert.ok(Math.abs(out.max.y - exact.max.y) < 1e-5);
    assert.ok(Math.abs(out.max.z - exact.max.z) < 1e-5);
  }
  geo.dispose();
  mesh.material.dispose();
});

test('setStaticSubtreeFrozen congela e restaura matrixAutoUpdate em toda a subárvore', () => {
  const root = new THREE.Group();
  const child = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  child.add(leaf);
  root.add(child);
  root.position.set(3, 1, 4);

  setStaticSubtreeFrozen(root, true);
  assert.equal(root.matrixAutoUpdate, false);
  assert.equal(child.matrixAutoUpdate, false);
  assert.equal(leaf.matrixAutoUpdate, false);
  assert.equal(leaf.matrixWorld.elements[12], 3);

  setStaticSubtreeFrozen(root, false);
  assert.equal(root.matrixAutoUpdate, true);
  assert.equal(child.matrixAutoUpdate, true);
  assert.equal(leaf.matrixAutoUpdate, true);

  leaf.geometry.dispose();
  leaf.material.dispose();
});

test('findInteractTarget em varredura única preserva prioridade e vagas ocupadas em cenário denso', () => {
  const actor = makeMini('player', { isPropOnly: false, x: 10, z: 10 });
  const miniatures = { [actor.id]: actor };

  // 250 props distantes de ruído
  for (let i = 0; i < 250; i += 1) {
    miniatures[`far-${i}`] = makeMini(`far-${i}`, {
      x: (i * 5) % 30,
      z: ((i * 7) % 20) + 15,
    });
  }

  // Barril e item pegável empilhados exatamente na mesma posição -> pickup vence drink
  miniatures['barrel-1'] = makeMini('barrel-1', {
    name: 'Barril de Cerveja',
    x: 10.8,
    z: 10,
  });
  miniatures['mug-1'] = makeMini('mug-1', {
    name: 'Caneca de Cerveja',
    x: 10.8,
    z: 10,
    pickupItem: { id: 'i1', name: 'Caneca', kind: 'potion', quantity: 1 },
  });

  const target1 = findInteractTarget(miniatures, actor, 'scene-test');
  assert.equal(target1?.kind, 'pickup');

  // Removendo o item, escolhe o barril
  delete miniatures['mug-1'];
  const target2 = findInteractTarget(miniatures, actor, 'scene-test');
  assert.equal(target2?.kind, 'drink');

  // Banco de 2 vagas com vaga 0 ocupada -> escolhe vaga 1
  delete miniatures['barrel-1'];
  miniatures['bench-1'] = makeMini('bench-1', {
    name: 'Banco de Taverna',
    x: 10.9,
    z: 10,
  });
  miniatures['npc-seated'] = makeMini('npc-seated', {
    isPropOnly: false,
    x: 10.6,
    z: 10,
    pose: 'sitting',
    restingOnId: 'bench-1',
    restingSlot: 0,
  });
  const target3 = findInteractTarget(miniatures, actor, 'scene-test');
  assert.equal(target3?.kind, 'chair');
  assert.equal(target3?.slot, 1);
  assert.equal(target3?.capacity, 2);
});

test('personagens normalizados não projetam auto-sombra congelada nem sofrem frustum culling ao correr', () => {
  const charRoot = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(0.6, 1.8, 0.4);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xccaa88 });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.position.y = 0.9;
  charRoot.add(bodyMesh);

  const { normalizedRoot: normalizedChar } = normalizeAndDimensionModel(charRoot, {
    footprint: 1,
    scaleMultiplier: 1,
    fixZUp: false,
    showBase: false,
    isPropOnly: false,
    finish: 'original',
    color: '#ffffff',
  });
  let charMeshCount = 0;
  normalizedChar.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      charMeshCount += 1;
      assert.equal(obj.castShadow, false, 'personagem móvel não deve projetar auto-sombra no shadow map estático');
      assert.equal(obj.receiveShadow, true, 'personagem deve continuar recebendo sombras do cenário');
      assert.equal(obj.frustumCulled, false, 'personagem não deve piscar por frustum culling');
    }
  });
  assert.ok(charMeshCount > 0);

  // Prop grande (ex.: árvore/casa) continua projetando sombra direcional no cenário
  const propRoot = new THREE.Group();
  const treeGeo = new THREE.BoxGeometry(1.5, 3.0, 1.5);
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x336633 });
  const treeMesh = new THREE.Mesh(treeGeo, treeMat);
  treeMesh.position.y = 1.5;
  propRoot.add(treeMesh);

  const { normalizedRoot: normalizedProp } = normalizeAndDimensionModel(propRoot, {
    footprint: 2,
    scaleMultiplier: 1,
    fixZUp: false,
    showBase: false,
    isPropOnly: true,
    finish: 'original',
    color: '#ffffff',
  });
  let propCastCount = 0;
  normalizedProp.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.castShadow) propCastCount += 1;
  });
  assert.ok(propCastCount > 0, 'estruturas e props grandes devem continuar projetando sombra');

  // Sombra de contato usa polygonOffset para evitar Z-fighting/piscada em rampas e pisos
  const contactTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  const contactShadow = createContactShadow(contactTex, 1);
  const shadowMat = contactShadow.material;
  assert.equal(shadowMat.polygonOffset, true);
  assert.ok(contactShadow.position.y >= 0.015);
  assert.ok(contactShadow.renderOrder >= 1);

  bodyGeo.dispose();
  bodyMat.dispose();
  treeGeo.dispose();
  treeMat.dispose();
  contactShadow.geometry.dispose();
  shadowMat.dispose();
  contactTex.dispose();
});
