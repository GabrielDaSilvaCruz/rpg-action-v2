import assert from 'node:assert/strict';
import test from 'node:test';
import { hooks } from './models.mjs';

const { GameHud } = await import('../src/utils/gameHud.ts');
const { findInteractTarget } = await import('../src/utils/interactTargets.ts');
const { BowInput } = await import('../src/utils/archery.ts');
hooks.deregister();

test('correr passando por uma fogueira não pisca o aviso nem mantém o alvo antigo', () => {
  const actor = { id: 'hero', x: 0, z: 0, sceneId: 'vale' };
  const fire = { ...actor, id: 'fire', name: 'Fogueira', isPropOnly: true };
  const current = () => findInteractTarget({ actor, fire }, actor, 'vale');
  assert.equal(current()?.activity, 'campfire');
  const history = [];
  const hud = new GameHud(mode => history.push(mode));
  for (let i = 0; i < 120; i++) {
    hud.update(i * 10, i === 45 ? 'ready' : 'moving');
    actor.z += 0.04;
  }
  hud.update(1300, 'ready');
  assert.deepEqual(history, ['moving']);
  hud.update(1350, 'ready');
  assert.deepEqual(history, ['moving', 'ready']);
  assert.equal(current(), null);
});

test('cancelar a mira para correr não dispara nem reabre o aviso durante o movimento', () => {
  const history = [];
  const hud = new GameHud(mode => history.push(mode));
  const bow = new BowInput();
  bow.begin('hero', 'vale', false, 0);
  bow.pull(100, 1);
  hud.update(100, 'aiming');
  bow.cancel();
  hud.update(200, 'moving');
  assert.equal(bow.release(300, 1), null);
  hud.update(310, 'ready');
  hud.update(320, 'aiming');
  hud.update(360, 'busy');
  hud.update(400, 'busy');
  hud.update(430, 'ready');
  assert.deepEqual(history, ['aiming', 'moving', 'aiming', 'busy', 'ready']);
});
