import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { hooks } from './models.mjs';
const { wildlifeHunt } = await import('../src/engine/wildlifeHunt.ts');
const { wildlifeModels, birds, fish, selectFish } = await import('../src/engine/wildlifeModels.ts');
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
  hunt.reserve({sceneId:'vale',wildlifeHit:aim(),toX:0,toZ:22,arrow:{toY:0,flightMs:400,contact:true}},100);
  hunt.update(499);
  assert.ok(bird.group.visible);
  assert.equal(aim(),undefined);
  hunt.update(500);
  assert.equal(bird.group.visible,false);
  hunt.update(28500);
  assert.equal(aim().name,bird.group.name);
  models.dispose();
});
