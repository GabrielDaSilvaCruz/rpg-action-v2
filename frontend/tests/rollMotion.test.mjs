import assert from 'node:assert/strict';
import test from 'node:test';
import { hero, hooks } from './models.mjs';
const { advanceRoll, startRoll, ROLL_SECONDS } = await import('../src/utils/rollMotion.ts');
hooks.deregister();

test('sem movimento, a cambalhota avança na direção do personagem em qualquer FPS', () => {
  for (const fps of [24, 60, 144]) {
    const roll = startRoll('hero', Math.PI / 2, 0, 0, 0);
    let distance = 0;
    for (let i = 0; i < fps; i++) distance += advanceRoll(roll, 1 / fps);
    assert.ok(Math.abs(roll.x * distance - 2.5) < 1e-6);
    assert.ok(Math.abs(roll.z) < 1e-6);
    assert.equal(advanceRoll(roll, 0.05), 0);
  }
});

test('recuo e analógico definem a direção sem aumentar a distância na diagonal', () => {
  assert.equal(startRoll('hero', 0, -1, 0, 0).z, -1);
  const roll = startRoll('hero', 0, 1, -0.3, 0.4);
  assert.equal(roll.x, -0.6);
  assert.equal(roll.z, 0.8);
});

test('o clipe termina junto com a cambalhota mesmo em movimento', async () => {
  const { ctl } = await hero('human_male');
  let finished = false;
  ctl.mixer.addEventListener('finished', ({ action }) => {
    if (action.getClip().name === 'Roll_Action') finished = true;
  });
  assert.ok(ctl.playEmote('roll'));
  ctl.setWalking(true);
  ctl.mixer.update(ROLL_SECONDS - 0.01);
  assert.equal(finished, false);
  ctl.mixer.update(0.02);
  assert.equal(finished, true);
});
