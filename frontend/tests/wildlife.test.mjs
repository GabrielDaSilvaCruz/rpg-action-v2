import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { hooks } from './models.mjs';
const { wildlifeHunt } = await import('../src/engine/wildlifeHunt.ts');
const { wildlifeModels, birds, fish, selectFish } = await import('../src/engine/wildlifeModels.ts');
const {
  swim,
  swimRoute,
  createBirdDropPhysics,
  stepBirdDropPhysics,
  FISH_BODY_RADIUS,
} = await import('../src/engine/wildlifeMotion.ts');
const {
  getContinuousCollisionPenetration,
  isPointBlockedByStaticWorld,
} = await import('../src/utils/collision.ts');
const {
  resolveBirdFallLanding,
  resolveFishDropLanding,
  resolveWildlife,
  isWildlifeLandingBlocked,
} = await import('../../backend/src/modules/rooms/wildlife.ts');
hooks.deregister();

test('espécies distintas reutilizam as malhas, com asas, caudas e nadadeiras móveis',()=>{
  const models=wildlifeModels();
  for (const [kind, catalog] of [['bird',birds],['fish',fish]]) {
    const names=new Set();
    for (let i=0;i<catalog.length;i++) {
      const model=models[kind](i);
      const copy=models[kind](i+catalog.length);
      assert.equal(model.group.name,catalog[i][0]);
      names.add(model.group.name);
      assert.equal(model.group.children[0].geometry,copy.group.children[0].geometry);
      assert.notEqual(model.group,copy.group);
      let draws=0;
      model.group.traverse(obj=>{
        if (!obj.isMesh) return;
        draws++;
        for(const attribute of Object.values(obj.geometry.attributes)) assert.ok(attribute.array.every(Number.isFinite));
        assert.ok(obj.geometry.index.array.every(index=>index<obj.geometry.attributes.position.count));
      });
      assert.equal(draws,kind==='bird'?3:4);
    }
    assert.equal(names.size,8);
  }
  models.dispose();
});

test('a vara mantém salmão e truta nos níveis originais e permite as oito espécies',()=>{
  assert.equal(selectFish(5,.1),2);
  assert.equal(selectFish(4,.1),1);
  assert.equal(selectFish(3,.12),1);
  assert.equal(selectFish(1,.01),0);
  assert.equal(new Set(Array.from({length:100},(_,i)=>selectFish(5,i/100))).size,8);
});

test('a mira respeita direção, carga e visibilidade e a captura desaparece apenas no impacto',()=>{
  const hunt=wildlifeHunt(), models=wildlifeModels();
  const bird=models.bird(0), prey=models.fish(0);
  const sky=new T.Group(), water=new T.Group();
  sky.add(bird.group);
  water.add(prey.group);
  bird.group.position.z=22;
  prey.group.position.z=4;
  hunt.reset('vale',[bird],[prey]);
  const aim=(spell,charge=1)=>hunt.aim(new T.Vector3(),new T.Vector3(0,0,1),{x:0,z:0},0,charge,spell);
  assert.equal(aim('water').id,'fish:0');
  prey.group.position.x=1;
  assert.equal(aim('poison'),undefined);
  assert.equal(aim(undefined,0),undefined);
  assert.equal(aim().id,'bird:0');
  assert.equal(aim('wind').name,bird.group.name);
  sky.visible=false;
  assert.equal(aim('wind'),undefined);
  sky.visible=true;
  prey.group.position.set(0,0,-3);
  hunt.reserve({sceneId:'vale',wildlifeHit:aim(),toX:1,toZ:22,arrow:{toY:0,flightMs:400,contact:true}},100);
  bird.group.position.x=.5;
  hunt.update(300);
  assert.ok(bird.group.position.x>=.5 && bird.group.position.x<.6);
  bird.group.position.x=.96;
  hunt.update(499);
  assert.ok(Math.abs(bird.group.position.x-1)<.001);
  assert.ok(bird.group.visible);
  assert.equal(aim(),undefined);
  hunt.update(500);
  assert.equal(bird.group.visible,false);
  bird.group.position.x=0;
  hunt.update(28500);
  assert.equal(aim().name,bird.group.name);
  models.dispose();
});

test('peixes aumentam velocidade e fogem ao andar/correr perto sem sair da água nem atravessar obstáculos', () => {
  const models = wildlifeModels();
  // Lago 9x9 de (2,2) até (10,10) com uma pedra sólida em (7,5)
  const isWater = (gx, gz) => gx >= 2 && gx <= 10 && gz >= 2 && gz <= 10;
  const rock = { x: 7, z: 5, half: 0.48 };
  const isBlocked = (x, z, r) => Math.abs(x - rock.x) < rock.half + r && Math.abs(z - rock.z) < rock.half + r;
  const query = { isWater, isBlocked };

  const swimmer = { ...models.fish(0), route: swimRoute(5, 5, 0, isWater) };
  // Estabiliza nado tranquilo sem ameaças
  for (let i = 0; i < 30; i += 1) {
    swim(swimmer, i * 0.03, 0.1, 0.03, [], query, [swimmer]);
  }
  const calmSpeed = Math.hypot(swimmer.phys.vx, swimmer.phys.vz);

  // Personagem andando perto à esquerda do peixe -> peixe acelera e foge para longe
  const startX = swimmer.phys.x;
  const startZ = swimmer.phys.z;
  const walker = [{ x: startX - 1.4, y: 0.12, z: startZ, speed: 2.35, running: false, radius: 0.3 }];
  for (let i = 0; i < 30; i += 1) {
    swim(swimmer, 1 + i * 0.03, 0.1, 0.03, walker, query, [swimmer]);
    assert.ok(isWater(Math.round(swimmer.phys.x), Math.round(swimmer.phys.z)), 'peixe nunca deve sair da água');
    assert.equal(isBlocked(swimmer.phys.x, swimmer.phys.z, 0.15), false, 'peixe nunca deve atravessar pedra/muro');
  }
  const walkFleeSpeed = Math.hypot(swimmer.phys.vx, swimmer.phys.vz);
  assert.ok(walkFleeSpeed > calmSpeed * 1.8, `esperava fuga acelerada ao andar (calmo=${calmSpeed.toFixed(2)}, fuga=${walkFleeSpeed.toFixed(2)})`);
  assert.ok(swimmer.phys.x > startX + 0.4, 'peixe deve se afastar do personagem andando');

  // Personagem correndo perto -> velocidade de fuga ainda maior
  const runner = [{ x: swimmer.phys.x - 1.8, y: 0.12, z: swimmer.phys.z, speed: 4.6, running: true, radius: 0.3 }];
  for (let i = 0; i < 25; i += 1) {
    swim(swimmer, 2 + i * 0.03, 0.1, 0.03, runner, query, [swimmer]);
    assert.ok(isWater(Math.round(swimmer.phys.x), Math.round(swimmer.phys.z)));
    assert.equal(isBlocked(swimmer.phys.x, swimmer.phys.z, 0.15), false);
  }
  const runFleeSpeed = Math.hypot(swimmer.phys.vx, swimmer.phys.vz);
  assert.ok(runFleeSpeed > walkFleeSpeed * 1.15, `esperava fuga mais rápida ao correr (andar=${walkFleeSpeed.toFixed(2)}, correr=${runFleeSpeed.toFixed(2)})`);

  // Colisão física impede o personagem de atravessar o peixe vivo ou abatido
  const tiles = {};
  for (let x = 0; x < 14; x += 1) {
    for (let z = 0; z < 14; z += 1) {
      tiles[`${x},${z}`] = { x, z, terrain: isWater(x, z) ? 'water' : 'grass', elevation: 0 };
    }
  }
  const player = { id: 'p1', name: 'Herói', x: 5, z: 5, rotationY: 0, footprint: 1, scaleMultiplier: 1, isPropOnly: false };
  const state = { cols: 14, rows: 14, tiles, miniatures: { p1: player } };
  const penOnFish = getContinuousCollisionPenetration(state, player, swimmer.phys.x, swimmer.phys.z, undefined, [
    { x: swimmer.phys.x, z: swimmer.phys.z, radius: FISH_BODY_RADIUS },
  ]);
  assert.ok(penOnFish > 0.3, 'personagem não deve atravessar peixe vivo na água');
  models.dispose();
});

test('ave abatida sobre/contra muro rotacionado rebate pela física e pousa fora do muro', () => {
  const tiles = {};
  for (let x = 0; x < 20; x += 1) {
    for (let z = 0; z < 20; z += 1) {
      tiles[`${x},${z}`] = { x, z, terrain: 'grass', elevation: 0 };
    }
  }
  // Muro longo rotacionado em 90° em (10, 10): largura 4, profundidade 0.6 -> estende-se de z=8 a z=12!
  const wall = {
    id: 'wall-1',
    name: 'Muro de Pedra',
    x: 10,
    z: 10,
    rotationY: Math.PI / 2,
    footprint: 1,
    scaleMultiplier: 1,
    collisionWidth: 4,
    collisionDepth: 0.6,
    isPropOnly: true,
    collision: true,
  };
  const board = { cols: 20, rows: 20, tiles, miniatures: { 'wall-1': wall }, environment: 'sunny' };

  // Ave abatida exatamente sobre o muro rotacionado (10, 11.2) com caçador em (7, 11.2)
  assert.equal(isWildlifeLandingBlocked(board, 10, 11.2, 0.42), true, 'ponto sobre muro rotacionado deve ser bloqueado');
  const landing = resolveBirdFallLanding(board, 10, 7.2, 11.2, 7, 11.2);
  assert.equal(
    isWildlifeLandingBlocked(board, landing.landX, landing.landZ, 0.42),
    false,
    `ave não pode pousar dentro do muro (${landing.landX.toFixed(2)}, ${landing.landZ.toFixed(2)})`
  );

  // Simulação física de queda no frontend também respeita o muro e pousa fora dele
  const bp = createBirdDropPhysics(10, 7.2, 11.2, landing.landX, landing.landZ, landing.fallMs);
  for (let i = 0; i < 160; i += 1) {
    stepBirdDropPhysics(bp, 0.025, landing.landX, landing.landZ, 0.215, false, (bx, bz, br) =>
      isPointBlockedByStaticWorld(board, bx, bz, br)
    );
  }
  assert.equal(bp.landed, true);
  assert.equal(isPointBlockedByStaticWorld(board, bp.x, bp.z, 0.34), false, 'ave caída no frontend deve parar fora do muro');
});

test('backend valida peixe que fugiu ao longo do rio conectado e pousa peixe abatido fora de pedras', () => {
  const tiles = {};
  for (let x = 0; x < 20; x += 1) {
    for (let z = 0; z < 20; z += 1) {
      // Rio em L conectado: z=5 de x=2..10 e x=10 de z=5..12
      const inRiver = (z === 5 && x >= 2 && x <= 10) || (x === 10 && z >= 5 && z <= 12);
      tiles[`${x},${z}`] = { x, z, terrain: inRiver ? 'water' : 'grass', elevation: 0 };
    }
  }
  const rockInWater = {
    id: 'rock-w',
    name: 'Rocha',
    x: 10,
    z: 9,
    rotationY: 0,
    footprint: 1,
    scaleMultiplier: 1,
    isPropOnly: true,
    collision: true,
  };
  const board = { cols: 20, rows: 20, tiles, miniatures: { 'rock-w': rockInWater }, environment: 'sunny' };
  const waterY = 0.06 + 0.032;

  // Peixe fugiu pela curva do rio (além das antigas 2 células) -> continua válido no backend!
  const hit = resolveWildlife(
    board,
    { id: 'fish:0', kind: 'fish', name: 'Peixe', x: 10, y: waterY - 0.19, z: 8 },
    false
  );
  assert.ok(hit, 'peixe que fugiu pelo rio conectado deve continuar podendo ser atingido');

  // Peixe abatido em cima da rocha na água é ajustado para água livre ao lado
  const fishDrop = resolveFishDropLanding(board, 10, 9);
  assert.equal(isWildlifeLandingBlocked(board, fishDrop.landX, fishDrop.landZ, 0.3), false);
});
