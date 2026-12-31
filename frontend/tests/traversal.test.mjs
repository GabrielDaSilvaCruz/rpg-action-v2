import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {hero,hooks,load,normalizeAndDimensionModel} from './models.mjs';
const {swimWeight,getCharacterGroundY,fishHasDepth,openWater,beginJump,stepJump}=await import('../src/engine/traversal.ts');
const {getContinuousCollisionPenetration:pen}=await import('../src/utils/collision.ts');
const {floatBody,createSwimRig}=await import('../src/engine/swimming.ts');
const {swim,swimRoute}=await import('../src/engine/wildlifeMotion.ts');
const {wildlifeModels}=await import('../src/engine/wildlifeModels.ts');
hooks.deregister();

const actor={id:'actor',x:2,z:3,footprint:1,collision:true};
const board={cols:12,rows:12,miniatures:{actor},tiles:{'3,3':{terrain:'water'},'4,3':{terrain:'water',prop:'bridge'}}};
test('nado somente em água livre',()=>{
  assert.ok(openWater(board,3,3));
  assert.ok(!openWater(board,4,3));
  assert.ok(!openWater(board,2,3));
});
test('altura dos pés libera caixote e banco, respeitando paredes, árvores e atores',()=>{
  for(const [prop,low] of [['wall',false],['tree',false],['bench',true],['crate',true],['pillar',false]]){
    const state={...board,tiles:{'4,3':{terrain:'grass',prop}}};
    assert.ok(pen(state,actor,4,3)>0);
    assert.equal(pen(state,actor,4,3,undefined,undefined,{feet:1})===0,low);
  }
  for(const [id,scale,prop,low] of [['q-tavern-crate-wood',.78,true,true],['q-home-fence-wood',1,true,true],
    ['q-tavern-barrel',2,true,false],['wall',1,true,false],['human',1,false,false]]){
    const item={id,x:4,z:3,assetId:id,footprint:1,scaleMultiplier:scale,isPropOnly:prop,collision:true};
    const state={...board,miniatures:{actor,item}};
    assert.ok(pen(state,actor,4,3)>0);
    assert.equal(pen(state,actor,4,3,undefined,undefined,{feet:1})===0,low);
  }
});
test('usa a altura da malha de objetos importados',()=>{
  const item={id:'prop',x:4,z:3,assetId:'custom',footprint:1,isPropOnly:true,collision:true};
  const state={...board,miniatures:{actor,item}};
  const check=h=>pen(state,actor,4,3,undefined,undefined,{feet:.71,heightOf:()=>h});
  assert.equal(check(.7),0);
  assert.ok(check(.72)>0);
  assert.ok(check(undefined)>0);
});
for (const fps of [20,60,120]) test('pouso no caixote e queda ao sair, '+fps+' FPS',()=>{
  const body={};
  assert.ok(beginJump(body));
  assert.ok(!beginJump(body));
  const state={...board,tiles:{'4,3':{terrain:'grass',prop:'crate'}}};
  let x=3, landings=0;
  for(let i=0;i<fps*3;i++){
    const next=x+2.35/fps;
    if((x<4||i>fps*1.3) && !pen(state,actor,next,3,undefined,undefined,{feet:body.jumpOffsetY})) x=next;
    const floor={height:0};
    pen(state,actor,x,3,undefined,undefined,{feet:body.jumpOffsetY,support:floor});
    if(stepJump(body,floor.height,1/fps)) landings++;
    if(i===fps) {
      assert.ok(x>=4);
      assert.equal(body.jumpOffsetY,.75);
    }
  }
  assert.ok(x>5);
  assert.equal(body.jumpOffsetY,0);
  assert.equal(landings,2);
});
for(const race of ['human_male','dwarf_male','elf_female','tiefling_male']) test('braçada, respiração e restauração da pose '+race,async()=>{
  const {body,visual,ctl}=await hero(race);
  const rig=createSwimRig(visual);
  const h=visual.userData.heroHeight;
  body.position.set(5,-.65,3);
  body.rotation.y=.62;
  const hand=visual.getObjectByName('hand_r');
  const head=visual.getObjectByName('Head');
  const positions=[];
  const left=visual.getObjectByName('hand_l');
  for (const phase of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
    ctl.stepMixer(1/60);
    floatBody(visual,body.position.y,0,-.085,h,phase,1,1);
    const before=hand.getWorldPosition(new T.Vector3());
    rig.pose(.62,phase,1,1);
    const rightPos=hand.getWorldPosition(new T.Vector3());
    const leftPos=left.getWorldPosition(new T.Vector3());
    positions.push(rightPos);
    if (phase===Math.PI/2) assert.ok(rightPos.y>0 && leftPos.y<0);
    if (phase===Math.PI*1.5) assert.ok(leftPos.y>0 && rightPos.y<0);
    const y=head.getWorldPosition(new T.Vector3()).y;
    assert.ok(y>0,'altura da base da cabeça '+y);
    rig.restore();
    assert.ok(before.distanceTo(hand.getWorldPosition(new T.Vector3()))<.0001);
  }
  assert.ok(positions[0].distanceTo(positions[2])>.1);
});

test('a borda de colisão não sustenta os pés ao lado do barril ou da caixa do píer',async()=>{
  for (const model of ['barrel','crate_wooden']) {
    const raw=await load('/models/quaternius/props/'+model+'.glb');
    const {normalizedRoot}=normalizeAndDimensionModel(raw,{isPropOnly:true,footprint:1,scaleMultiplier:.78,showBase:false,finish:'original'});
    const bounds=normalizedRoot.userData.localBounds;
    const item={id:'prop',assetId:model,x:4,z:3,rotationY:.72,footprint:1,scaleMultiplier:.78,isPropOnly:true,collision:true};
    const state={...board,miniatures:{actor,item}};
    const jump={feet:1,heightOf:()=>bounds.maxY,boundsOf:()=>bounds,support:{height:0}};
    function support(u,v) {
      jump.support.height=0;
      const dx=u*bounds.maxX, dz=v*bounds.maxZ;
      const c=Math.cos(item.rotationY),s=Math.sin(item.rotationY);
      pen(state,actor,4+dx*c+dz*s,3+dz*c-dx*s,undefined,undefined,jump);
      return jump.support.height;
    }
    assert.equal(support(0,0),bounds.maxY);
    assert.equal(support(1.1,0),0);
    assert.equal(support(.8,.8),model==='barrel'?0:bounds.maxY);
  }
});

for (const elevation of [0,1]) test('transição de nado na rampa de areia, elevação '+elevation,()=>{
  const tiles={};
  for(let x=0;x<6;x++) for(let z=0;z<6;z++){
    tiles[x+','+z]={x,z,terrain:x?'water':'sand',elevation:x?0:elevation};
  }
  const state={tiles}, waterY=.092;
  assert.equal(swimWeight(state,.52,2,waterY),0);
  assert.equal(swimWeight(state,1.4,2,waterY),1);
  let previous=0;
  for(let i=50;i<=140;i++){
    const weight=swimWeight(state,i/100,2,waterY);
    assert.ok(weight>=previous && weight-previous<.06);
    if(getCharacterGroundY(state,i/100,2)>=waterY) assert.equal(weight,0);
    previous=weight;
  }
  const models=wildlifeModels();
  const isWater=(x,z)=>openWater(state,x,z);
  const query={isWater,isBlocked:(x,z)=>!fishHasDepth(state,x,z,waterY)};
  const fish={...models.fish(0),route:swimRoute(1,2,0,isWater)};
  for(let i=0;i<300;i++){
    swim(fish,i/30,waterY,i?1/30:0,[],query);
    assert.ok(fish.group.visible);
    const {x,y,z}=fish.group.position;
    assert.ok(y>getCharacterGroundY(state,x,z)+.1);
  }
  models.dispose();
});

test('canal coberto por areia não cria peixe nem colisão dentro da rampa',()=>{
  const models=wildlifeModels();
  const tiles={};
  for(let x=0;x<3;x++) for(let z=0;z<3;z++){
    tiles[x+','+z]={x,z,terrain:x===1?'water':'sand',elevation:x===1?0:1};
  }
  const state={tiles};
  const isWater=(x,z)=>openWater(state,x,z);
  const query={isWater,isBlocked:(x,z)=>!fishHasDepth(state,x,z,.092)};
  const fish={...models.fish(0),route:swimRoute(1,1,0,isWater)};
  swim(fish,0,.092,.03,[],query);
  assert.equal(fish.group.visible,false);
  assert.equal(fish.phys,undefined);
  for(const tile of Object.values(tiles)) tile.terrain='water';
  swim(fish,1,.092,.03,[],query);
  assert.ok(fish.group.visible && fish.phys);
  models.dispose();
});
