// No backend, execute com node --test tests/archery.test.cjs
const root = process.env.TEST_COMPILED ? '../dist' : '../src';
if (!process.env.TEST_COMPILED) require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { traceArrow, canShoot, spendArrow, surprisedBy } = require(root + '/modules/rooms/archery');
const { RoomsGateway } = require(root + '/modules/rooms/rooms.gateway');

function hunt() {
  const actor = {
    id: 'hero', name: 'Ana', ownerName: 'Ana', x: 5, z: 4, rotationY: 0, hp: 35,
    pose: 'crouching', modularEquipment: { leftHandWeapon: 'bow_wooden' },
    inventory: [{ id: 'ammo', name: 'Flecha de Caça', kind: 'misc', quantity: 2 }],
  };
  const monster = { id: 'prey', name: 'Fera', x: 5, z: 11, rotationY: 0, hp: 24, sheet: { isMonster: true } };
  const board = { roomId: 'test', activeSceneId: 'forest', tiles: {}, miniatures: { hero: actor, prey: monster } };
  const ray = [0.55, -0.68, 8.52];
  const shot = { sceneId: 'forest', attackerId: 'hero', camera: [4.45, 1.1, 2.48],
    direction: ray.map(n => n / Math.hypot(...ray)), charge: 1 };
  return { actor, monster, board, shot };
}

test('a flecha converge no centro da câmera e o alcance varia com a puxada', () => {
  const { board, actor, shot, monster } = hunt();
  const result = traceArrow(board, actor, shot);
  assert.equal(result.targetId, monster.id);
  assert.ok(result.arrow.flightMs > 200 && result.arrow.arc > 0);
  assert.equal(traceArrow(board, actor, { ...shot, charge: 0 }).targetId, undefined);
  assert.equal(traceArrow(board, actor, { ...shot, direction: [1, 0, 0] }).targetId, undefined);
  assert.equal(traceArrow(board, actor, { ...shot, direction: [0, 0, NaN] }), null);
  assert.equal(traceArrow(board, actor, { ...shot, camera: [6, 1, 23] }), null);
});

test('a primeira criatura, o terreno e a cobertura ao lado da mão bloqueiam o tiro', () => {
  const { board, actor, shot, monster } = hunt();
  board.miniatures.near = { ...monster, id: 'near', z: 8 };
  assert.equal(traceArrow(board, actor, shot).targetId, 'near');
  board.miniatures.near.dead = true;
  board.tiles['5,9'] = { elevation: 3 };
  assert.equal(traceArrow(board, actor, shot).targetId, undefined);
  board.tiles = {};
  board.miniatures.cover = { id: 'cover', x: 5, z: 5, isPropOnly: true, collisionWidth: 0.5, rotationY: 0.1 };
  // A narrow unidentified prop is estimated at 0.5 m, below the shot.
  assert.equal(traceArrow(board, actor, shot).targetId, monster.id);
  board.miniatures.cover.assetName = 'Parede';
  const stopped = traceArrow(board, actor, shot);
  assert.equal(stopped.targetId, undefined);
  assert.ok(stopped.toZ < 5);
  board.miniatures.cover.collision = false;
  assert.equal(traceArrow(board, actor, shot).targetId, monster.id);
});

test('somente pelas costas e agachado ou contra um alvo deitado', () => {
  const { actor, monster } = hunt();
  assert.equal(surprisedBy(actor, monster), true);
  monster.rotationY = Math.PI;
  assert.equal(surprisedBy(actor, monster), false);
  actor.pose = 'standing';
  monster.rotationY = 0;
  assert.equal(surprisedBy(actor, monster), false);
  monster.pose = 'lying';
  assert.equal(surprisedBy(actor, monster), true);
});

test('trocar de arma, sentar, trabalhar e ficar sem munição impedem o disparo', () => {
  const { actor } = hunt();
  assert.ok(canShoot(actor));
  assert.ok(canShoot({ ...actor, modularEquipment: { leftHandWeapon: 'bow_skull' } }));
  assert.ok(canShoot({ ...actor, modularEquipment: { rightHandWeapon: 'bow_skull' } }));
  assert.ok(!canShoot({ ...actor, modularEquipment: { rightHandWeapon: 'bow_skull_fake' } }));
  assert.ok(canShoot({ ...actor, modularEquipment: { rightHandWeapon: 'bow_dark' } }));
  for (const patch of [{ pose: 'sitting' }, { pose: 'lying' }, { hp: 0 }, { activityPose: 'mining' }, { modularEquipment: {} }])
    assert.ok(!canShoot({ ...actor, ...patch }));
  const empty = spendArrow(spendArrow(actor.inventory));
  assert.deepEqual(empty, []);
  assert.equal(spendArrow(empty), null);
  assert.equal(actor.inventory[0].quantity, 2);
});

function game(t) {
  const { actor, monster, board, shot } = hunt();
  const events = [];
  const session = { user: { name: 'Ana', role: 'player' }, ws: { readyState: 1, send: json => events.push(JSON.parse(json)) } };
  const gateway = new RoomsGateway();
  gateway.broadcast = (_, event) => events.push(event);
  gateway.schedulePersistToPostgres = () => {};
  const shoot = (patch = {}) => gateway.shootBow(board, session, { ...shot, ...patch });
  const pickup = (itemMiniId, actorMiniId = actor.id) => gateway.pickupItem(board, session, itemMiniId, actorMiniId);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 });
  return { actor, monster, board, session, events, shoot, pickup };
}

test('o servidor cobra uma flecha por disparo, inclusive se errar, e mantém a caça por 45 s', t => {
  const { actor, monster, board, events, shoot } = game(t);
  shoot({ direction: [1, 0, 0], targetId: monster.id });
  shoot();
  assert.equal(actor.inventory[0].quantity, 1);
  t.mock.timers.tick(900);
  assert.equal(monster.hp, 24);
  shoot();
  assert.equal(monster.hp, 24);
  assert.equal(actor.inventory.length, 0);
  t.mock.timers.tick(500);
  assert.equal(monster.hp, 0);
  assert.ok(monster.dead);
  assert.ok(events.some(e => e.type === 'bow:impact' && e.payload.surprise && e.payload.damage === 28));
  assert.ok(board.miniatures.prey);
  t.mock.timers.tick(45000);
  assert.equal(board.miniatures.prey, undefined);
});

test('não gasta flecha de outro jogador, em outro mapa ou fora da vez, nem dá ataque extra', t => {
  const { actor, board, session, shoot, monster } = game(t);
  session.user.name = 'João';
  shoot();
  session.user.name = 'Ana';
  shoot({ sceneId: 'elsewhere' });
  board.combat = { active: true, phase: 'turns', sceneId: 'forest', turn: { miniId: 'x' }, entries: [{ miniId: actor.id }] };
  shoot();
  assert.equal(actor.inventory[0].quantity, 2);
  board.combat.turn.miniId = actor.id;
  shoot();
  t.mock.timers.tick(1200);
  shoot();
  assert.equal(monster.hp, 10);
  assert.equal(actor.inventory[0].quantity, 1);
  assert.equal(board.combat.turn.attacks, 1);
});

test('alvo pode sair da trajetória, e um alvo já alertado não recebe outra surpresa', t => {
  const { monster, shoot } = game(t);
  shoot();
  monster.x += 1;
  t.mock.timers.tick(1100);
  assert.equal(monster.hp, 24);
  monster.x -= 1;
  shoot();
  t.mock.timers.tick(1000);
  assert.equal(monster.hp, 10);
});

test('somente conjuradores lançam os quatro elementos, com validação da mira, recarga e sem gastar flechas', t => {
  const { actor, monster, board, shoot, events } = game(t);
  shoot({ spell: 'fire' });
  assert.equal(actor.inventory[0].quantity, 2);
  actor.modularEquipment = { rightHandWeapon: 'staff_astral' };
  for (const spell of ['ice', 'toString', '', null, ['fire']]) shoot({ spell });
  shoot({ spell: 'fire', direction: [0,0,0] });
  assert.ok(!events.some(event => event.type === 'attack:triggered'));
  assert.ok(!canShoot(actor));
  assert.ok(canShoot({ ...actor, modularEquipment: {}, sheet: { classOrRole: 'Mago' } }, 'fire'));
  assert.ok(canShoot({ ...actor, modularEquipment: { regalia: 'bone' } }, 'poison'));
  board.combat = { active: true, phase: 'turns', sceneId: 'forest', turn: { miniId: 'x' }, entries: [{ miniId: actor.id }] };
  shoot({ spell: 'fire' });
  assert.equal(board.combat.turn.attacks, undefined);
  board.combat.turn.miniId = actor.id;
  shoot({ spell: 'fire', charge: 40 });
  shoot({ spell: 'water' });
  t.mock.timers.tick(1000);
  shoot({ spell: 'wind' });
  assert.equal(monster.hp, 24);
  t.mock.timers.tick(1499);
  assert.equal(monster.hp, 24);
  t.mock.timers.tick(1);
  assert.equal(board.combat.turn.attacks, 1);
  assert.equal(actor.inventory[0].quantity, 2);
  assert.equal(monster.hp, 8);
  assert.equal(events.filter(event => event.type === 'attack:triggered').length, 1);
});

test('água cura somente após contato e respeita o máximo de vida', t => {
  const { actor, monster, shoot } = game(t);
  actor.modularEquipment = { rightHandWeapon: 'staff_ruby' };
  actor.inventory = [];
  actor.maxHp = 37;
  shoot({ spell: 'water', direction: [1,0,0] });
  t.mock.timers.tick(1000);
  assert.equal(actor.hp, 35);
  shoot({ spell: 'water' });
  assert.equal(monster.hp, 24);
  t.mock.timers.tick(2499);
  assert.equal(monster.hp, 24);
  assert.equal(actor.hp, 35);
  t.mock.timers.tick(1);
  assert.equal(monster.hp, 14);
  assert.equal(actor.hp, 37);
});

test('veneno acompanha a vítima por três pulsos e para quando ela muda de cena', t => {
  const { actor, monster, shoot } = game(t);
  actor.modularEquipment = { regalia: 'bone' };
  shoot({ spell: 'poison' });
  t.mock.timers.tick(650);
  assert.equal(monster.hp, 17);
  monster.x += 3;
  for (let i = 1; i <= 3; i++) {
    t.mock.timers.tick(1000);
    assert.equal(monster.hp, 17 - 3 * i);
  }
  monster.x -= 3;
  shoot({ spell: 'poison' });
  t.mock.timers.tick(600);
  assert.equal(monster.hp, 1);
  monster.sceneId = 'elsewhere';
  t.mock.timers.tick(4000);
  assert.equal(monster.hp, 1);
});

test('vento viaja em linha reta, mais rápido e longe, mas não atravessa paredes', () => {
  const { actor, board, monster, shot } = hunt();
  const wind = { ...shot, spell: 'wind' };
  const path = traceArrow(board, actor, wind);
  assert.equal(path.arrow.arc, 0);
  assert.ok(path.arrow.flightMs < traceArrow(board, actor, shot).arrow.flightMs);
  board.tiles['5,7'] = { collision: true };
  assert.equal(traceArrow(board, actor, wind).targetId, undefined);
  board.tiles = {};
  delete board.miniatures[monster.id];
  const straight = { ...shot, direction: [0,0,1] };
  assert.ok(traceArrow(board, actor, { ...straight, spell: 'wind' }).toZ >
    traceArrow(board, actor, { ...straight, spell: 'fire' }).toZ + 7);
});

test('só fogo e água recebem tempo para circular uma criatura, nunca uma parede', () => {
  const { board, actor, monster, shot } = hunt();
  for (const spell of ['fire', 'water', 'wind', 'poison']) {
    const { arrow } = traceArrow(board, actor, { ...shot, spell });
    if (spell === 'fire' || spell === 'water') {
      assert.deepEqual(arrow.orbit, { x: monster.x, z: monster.z, size: 1 });
      assert.equal(arrow.flightMs, 2500);
    } else assert.equal(arrow.orbit, undefined);
  }
  board.tiles['5,9'] = { elevation: 3 };
  const wall = traceArrow(board, actor, { ...shot, spell: 'water' });
  assert.equal(wall.arrow.orbit, undefined);
  assert.ok(wall.arrow.flightMs < 300);
});

function wildlifeShot(board, actor, kind, spell) {
  board.cols = board.rows = 20;
  board.tiles['5,9'] = { terrain:'water', elevation:0 };
  if (spell) actor.modularEquipment = { rightHandWeapon: 'staff_astral' };
  const camera = [actor.x,.81,actor.z];
  const point = kind === 'fish' ? [5,-.065,9] : [19*.28+4.5,8.2,19*.28];
  const ray = point.map((v,i)=>v-camera[i]);
  return {
    sceneId:'forest', attackerId:actor.id, charge:1, camera, spell,
    direction:ray.map(v=>v/Math.hypot(...ray)),
    wildlifeTarget:{ kind, id:kind+':0', name:'Nome enviado pelo cliente', x:point[0],y:point[1],z:point[2] },
  };
}

for (const spell of [undefined,'fire','water','wind','poison']) for (const kind of ['bird','fish']) {
  test(`${spell||'flecha'} derruba ${kind} no impacto e só recompensa ao ir até lá recolher`,t=>{
    const {actor,board,shoot,pickup,events}=game(t);
    const input=wildlifeShot(board,actor,kind,spell);
    shoot(input);
    const effect=events.find(e=>e.type==='attack:triggered').payload.effect;
    assert.equal(effect.wildlifeHit.name,kind==='bird'?'Arara Rubra':'Peixe da Baía');
    assert.equal(actor.inventory[0].quantity,spell?2:1);
    t.mock.timers.tick(effect.arrow.flightMs-1);
    assert.equal(Object.keys(board.miniatures).filter(k=>k.startsWith('wildlife-drop-')).length,0);
    t.mock.timers.tick(1);
    // No impacto: nasce a ave caída no chão ou o peixe boiando na água, sem teleportar loot.
    const dropKey=Object.keys(board.miniatures).find(k=>k.startsWith('wildlife-drop-'));
    assert.ok(dropKey);
    const drop=board.miniatures[dropKey];
    assert.equal(drop.remoteUrl,`wildlife:${kind}:0`);
    assert.equal(drop.wildlifeDrop.kind,kind);
    assert.equal(!!drop.wildlifeDrop.arrow,!spell);
    if (!spell) {
      const {yaw,pitch}=drop.wildlifeDrop.arrow;
      assert.ok(Number.isFinite(pitch));
      assert.ok(Math.abs(yaw+drop.rotationY-Math.atan2(effect.toX-actor.x,effect.toZ-actor.z))<1e-6);
    }
    if (kind==='bird') {
      const angle=.18*1.18*effect.arrow.flightMs/1000;
      assert.ok(Math.abs(effect.toZ-(19*.28+5.2*Math.sin(angle)))<.003);
      assert.ok(effect.toZ>input.wildlifeTarget.z);
      assert.equal(drop.wildlifeDrop.startZ,Number(effect.toZ.toFixed(3)));
    }
    assert.equal(actor.inventory.length,1);
    // Tentar pegar de longe é bloqueado.
    pickup(dropKey);
    assert.ok(board.miniatures[dropKey]);
    assert.equal(actor.inventory.length,1);
    // Ao se aproximar e coletar, recebe o loot e o XP reais.
    const prevX=actor.x, prevZ=actor.z;
    actor.x=drop.x; actor.z=drop.z;
    pickup(dropKey);
    assert.equal(board.miniatures[dropKey],undefined);
    const qty=name=>actor.inventory.find(it=>it.name===name)?.quantity;
    assert.equal(qty('Flecha de Caça'),2);
    assert.equal(actor.adventureProgress.huntingXp,kind==='bird'?20:15);
    if(kind==='bird'){
      assert.equal(qty('Pena de Ave'),2);
      assert.equal(qty('Carne de Ave'),1);
    } else {
      assert.equal(qty('Peixe da Baía'),1);
      assert.equal(actor.adventureProgress.fishingXp,15);
    }
    // Volta ao ponto de disparo e confirma cooldown de respawn.
    actor.x=prevX; actor.z=prevZ;
    t.mock.timers.tick(800);
    shoot(input);
    t.mock.timers.tick(1000);
    assert.equal(Object.keys(board.miniatures).filter(k=>k.startsWith('wildlife-drop-')).length,0);
    if(spell) {
      t.mock.timers.tick(28000);
      shoot(input);
      t.mock.timers.tick(1000);
      const dropKey2=Object.keys(board.miniatures).find(k=>k.startsWith('wildlife-drop-'));
      assert.ok(dropKey2);
      actor.x=board.miniatures[dropKey2].x;
      actor.z=board.miniatures[dropKey2].z;
      pickup(dropKey2);
      assert.equal(qty(kind==='bird'?'Carne de Ave':'Peixe da Baía'),2);
    }
  });
}

test('a fauna respeita obstáculos, habitat, alcance e identidade da sala',()=>{
  const {board,actor}=hunt();
  const shot=wildlifeShot(board,actor,'fish','water');
  const trace=()=>traceArrow(board,actor,shot)?.wildlifeHit;
  assert.ok(trace());
  board.tiles['5,6']={terrain:'grass',collision:true};
  assert.equal(trace(),undefined);
  delete board.tiles['5,6'];
  shot.wildlifeTarget.id='fish:99';
  assert.equal(trace(),undefined);
  shot.wildlifeTarget.id='fish:0';
  board.tiles={};
  assert.equal(trace(),undefined);
  const bird=wildlifeShot(board,actor,'bird','wind');
  board.environment='interior-wood';
  assert.equal(traceArrow(board,actor,bird)?.wildlifeHit,undefined);
  board.environment='sunny';
  assert.equal(traceArrow(board,actor,{...bird,direction:[0,1,0]})?.wildlifeHit,undefined);
  actor.x=0; actor.z=19;
  const far=wildlifeShot(board,actor,'bird','poison');
  assert.equal(traceArrow(board,actor,{...far,charge:0})?.wildlifeHit,undefined);
  assert.ok(traceArrow(board,actor,{...far,spell:'wind'})?.wildlifeHit);
});

test('a magia acerta a superfície junto à margem mas uma parede ainda protege o peixe',()=>{
  const {board,actor}=hunt();
  const input=wildlifeShot(board,actor,'fish','fire');
  for (let z=4;z<9;z++) board.tiles['5,'+z]={terrain:'grass',elevation:0};
  const splash=traceArrow(board,actor,input);
  assert.equal(splash.wildlifeHit?.id,'fish:0');
  assert.equal(splash.arrow.toY,.092);
  board.tiles['5,8'].collision=true;
  assert.equal(traceArrow(board,actor,input).wildlifeHit,undefined);
});

test('flecha fica no muro e volta uma única vez para a mochila de quem se aproximar', t => {
  const { actor, board, shoot, events, pickup, session } = game(t);
  board.tiles['5,8'] = { terrain:'grass', collision:true };
  shoot({ camera:[5,.81,4], direction:[0,0,1] });
  const effect = events.find(e=>e.type==='attack:triggered').payload.effect;
  const arrows = () => Object.values(board.miniatures).filter(m=>m.embeddedArrow);
  t.mock.timers.tick(effect.arrow.flightMs-1);
  assert.equal(arrows().length,0);
  t.mock.timers.tick(1);
  const [arrow] = arrows();
  assert.equal(arrow.z,effect.toZ);
  assert.equal(arrow.embeddedArrow.y,effect.arrow.toY);
  assert.ok(Number.isFinite(arrow.embeddedArrow.pitch));
  pickup(arrow.id);
  assert.equal(actor.inventory[0].quantity,1);
  actor.z=arrow.z-.6;
  session.user.name='Outro';
  pickup(arrow.id);
  assert.equal(arrows().length,1);
  session.user.name='Ana';
  pickup(arrow.id);
  pickup(arrow.id);
  assert.equal(arrows().length,0);
  assert.equal(actor.inventory[0].quantity,2);
});

test('magias não deixam flechas no terreno',t=>{
  const {actor, board, shoot}=game(t);
  actor.modularEquipment={rightHandWeapon:'staff_ruby'};
  shoot({spell:'wind',camera:[5,.81,4],direction:[0,-.6,.8]});
  t.mock.timers.tick(1200);
  assert.ok(!Object.values(board.miniatures).some(m=>m.embeddedArrow));
});

test('efeito do turno leva o ataque escolhido e preserva erro mesmo com arco equipado', () => {
  const { actor, monster, board } = hunt();
  actor.sceneId = 'forest';
  const gateway = Object.create(RoomsGateway.prototype);
  const effects = [];
  gateway.broadcast = (_, msg) => effects.push(msg.payload.effect);
  for (const [attackName, hit] of [['Machado Grande de Batalha', true], ['Arco Curto', false]]) {
    board.combat = { active: true, action: { attackName, hit } };
    gateway.broadcastAttackVisual(board, actor, monster);
    const effect = effects.at(-1);
    assert.equal(effect.attackName, attackName);
    assert.equal(effect.hit, hit);
    assert.equal(effect.attackerId, actor.id);
  }
  assert.equal(actor.inventory[0].quantity, 2);
});
