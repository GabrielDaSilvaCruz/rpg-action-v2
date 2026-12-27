// No backend, execute com node --test tests/archery.test.cjs
require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { traceArrow, canShoot, spendArrow, surprisedBy } = require('../src/modules/rooms/archery');
const { RoomsGateway } = require('../src/modules/rooms/rooms.gateway');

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
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 });
  return { actor, monster, board, session, events, shoot };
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
