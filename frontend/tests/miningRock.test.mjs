import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { hooks, load, normalizeAndDimensionModel } from './models.mjs';

const { syncMiningRock, disposeMiningRock, miningContact } = await import('../src/engine/miningRock.ts');
const { createRockDebris } = await import('../src/engine/rockDebris.ts');
const { GATHER, recordMiningHit, rockStage } = await import('../src/utils/gathering.ts');
hooks.deregister();

const cracks = new T.MeshBasicMaterial();
const getStone = root => root.getObjectByProperty('isMesh', true);
const intact = { kind: 'mining' };

for (const id of [1,2]) {
  test('veio ' + id + ' perde material na direção da picareta e renasce intacto', async () => {
    const raw = await load('/models/quaternius/nature/rock_' + id + '.glb');
    const { normalizedRoot: root } = normalizeAndDimensionModel(raw, {
      footprint: id, scaleMultiplier: 1, isPropOnly: true, finish: 'original',
    });
    root.position.set(7, 1.25, 12);
    root.rotation.y = .83;
    const other = root.clone();
    const mesh = getStone(root), original = mesh.geometry;
    const before = original.attributes.position.array.slice();
    const hits = [];
    const debris = { burst: (face,stage) => hits.push({face, stage}) };
    const sync = (data, target = root) => syncMiningRock(target, data, cracks, debris);
    sync(intact);
    let station = intact;
    for (let i = 0; i < GATHER.hits-1; i++) {
      const target = { x: 7, z: 12, originX: 7 + .5*i, originZ: 14 };
      const miningAngles = recordMiningHit(station,i,target);
      const contact = miningContact(root,miningAngles[i]);
      const previous = mesh.geometry;
      station = { ...station, damageStage: i+1, miningAngles };
      assert.equal(sync(station),true);
      assert.equal(sync(station),false);
      assert.equal(hits.length,i+1);
      assert.ok(hits[i].face.impact.distanceTo(contact.impact) < .01);
      assert.notEqual(mesh.geometry,previous);
      assert.deepEqual(root.scale.toArray(),[1,1,1]);
      assert.equal(getStone(other).geometry,original);
      const {position, normal, uv} = mesh.geometry.attributes;
      assert.ok(position.count > 30 && normal.count === position.count && uv.count === position.count);
      for (const attr of [position,normal,uv]) assert.ok(attr.array.every(Number.isFinite));
      const point = new T.Vector3();
      let furthest = -Infinity;
      for (let j = 0; j < position.count; j++) {
        point.fromBufferAttribute(position,j).applyMatrix4(mesh.matrixWorld).sub(contact.impact);
        furthest = Math.max(furthest,point.dot(contact.normal));
      }
      assert.ok(furthest < -.01,'a face atingida precisa recuar');
    }
    sync(station,other);
    assert.deepEqual(getStone(other).geometry.attributes.position.array,mesh.geometry.attributes.position.array);
    assert.equal(hits.length,4,'entrar na sala não repete os impactos');
    disposeMiningRock(other);
    assert.equal(getStone(other).geometry,original);
    const broken = { ...station, damageStage: 5, respawnsAt: Date.now()+12000 };
    sync(broken);
    assert.equal(hits.length,5);
    assert.equal(root.visible,false);
    assert.equal(sync(broken),false);
    sync({...broken,respawnsAt:Date.now()-1});
    assert.equal(root.visible,true);
    assert.equal(mesh.geometry,original);
    assert.deepEqual(original.attributes.position.array,before);
    assert.equal(hits.length,5);
    disposeMiningRock(root);
  });
}

test('salas antigas e novos ciclos não reaproveitam golpes indevidos', () => {
  const target = { x: 0, z: 0, originX: 1, originZ: 0 };
  assert.deepEqual(recordMiningHit(intact,2,target),[0,0,Math.PI/2]);
  const respawn = { damageStage: 5, miningAngles: [1,2,3,4,5], respawnsAt: 5 };
  assert.deepEqual(recordMiningHit(respawn,rockStage(respawn,6),target),[Math.PI/2]);
  assert.equal(rockStage({damageStage:5},10),0);
});

test('as lascas sobem, quicam, repousam no piso e são liberadas mesmo sem o minerador', () => {
  const debris = createRockDebris();
  const { group } = debris;
  const [chips,shadows,clouds] = group.children;
  const face = { center: new T.Vector3(1,3,0), impact: new T.Vector3(1,3,0), normal: new T.Vector3(0,0,1), radius: 1 };
  debris.burst(face,1);
  const tick = () => debris.step(1/60,()=>2);
  const matrix = new T.Matrix4();
  const height = () => { chips.getMatrixAt(0,matrix); return matrix.elements[13]; };
  tick();
  assert.ok(chips.count >= 8 && clouds.count > 0);
  let prev = height(), falling = false, bounced = false;
  tick();
  assert.ok(height() > prev);
  for(let i=0;i<120;i++) {
    tick();
    const y = height();
    assert.ok(y >= 2);
    if (y < prev) falling = true;
    if (falling && y > prev + .001) bounced = true;
    prev = y;
  }
  assert.ok(bounced);
  assert.ok(height() < 2.1);
  assert.equal(shadows.count,chips.count);
  assert.equal(clouds.count,0);
  for(let i=0;i<6;i++) debris.burst(face,GATHER.hits);
  tick();
  assert.ok(chips.count <= chips.instanceMatrix.count);
  for(let i=0;i<510;i++) tick();
  assert.equal(group.visible,false);
  assert.equal(chips.count,0);
  debris.dispose();
});
