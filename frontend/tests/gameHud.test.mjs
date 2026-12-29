import assert from 'node:assert/strict';
import test from 'node:test';
import { hooks } from './models.mjs';

const { GameHud } = await import('../src/utils/gameHud.ts');
const { findInteractTarget } = await import('../src/utils/interactTargets.ts');
const { BowInput, buildSpellShotPayload, SPELL_STATS } = await import('../src/utils/archery.ts');
const { combatBlockReason, combatMovementSummary } = await import('../src/utils/combatTurns.ts');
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

test('segurar os dois botões perto da fogueira e começar a correr antes de soltar não dispara e só reabre a ação ao parar', () => {
  const actor = { id: 'mage', x: 0, z: 0, sceneId: 'vale' };
  const fire = { ...actor, id: 'fire', name: 'Fogueira', isPropOnly: true };
  const history = [];
  const hud = new GameHud(mode => history.push(mode));
  const bow = new BowInput();

  // Perto da fogueira: inicia mira (botão direito) e carrega feitiço (botão esquerdo).
  assert.equal(findInteractTarget({ actor, fire }, actor, 'vale')?.activity, 'campfire');
  bow.begin('mage', 'vale', false, 100);
  hud.update(100, 'aiming');
  bow.pull(140, 1);
  assert.ok(bow.charge(320) > 0);

  // Começa a correr (W + Shift) antes de soltar qualquer botão do mouse:
  // cancela a mira e transita direto para moving (sem piscar ready).
  bow.cancel();
  hud.update(350, 'moving');

  // Soltar esquerdo depois direito (ou direito depois esquerdo) não dispara.
  assert.equal(bow.release(420, 1), null);
  assert.equal(bow.active, null);

  // Continua correndo; para ainda perto da fogueira -> aguarda pausa de 150ms.
  hud.update(450, 'moving');
  hud.update(520, 'ready');
  assert.deepEqual(history, ['aiming', 'moving']);

  hud.update(610, 'ready');
  assert.deepEqual(history, ['aiming', 'moving', 'ready']);
  assert.equal(findInteractTarget({ actor, fire }, actor, 'vale')?.activity, 'campfire');
});

test('em combate por turnos não permite andar fora da própria vez nem durante ação em andamento', () => {
  const hero = { id: 'hero', name: 'Eldrin', x: 5, z: 5, hp: 40, maxHp: 40, sceneId: 'vale' };
  const goblin = { id: 'goblin', name: 'Goblin', x: 9, z: 5, hp: 18, maxHp: 18, sceneId: 'vale' };
  const baseState = {
    activeSceneId: 'vale',
    miniatures: { hero, goblin },
    combat: {
      active: true,
      sceneId: 'vale',
      phase: 'turns',
      entries: [{ id: 'hero', miniId: 'hero' }, { id: 'goblin', miniId: 'goblin' }],
      turn: { miniId: 'goblin', x: 9, z: 5, moveMax: 6, attacks: 0 },
    },
  };

  // Na vez do Goblin, Eldrin não pode andar.
  assert.match(combatBlockReason(baseState, hero, 'move', 6, 5) || '', /não é a sua vez/i);

  // Na fase de iniciativa, ninguém anda.
  const initState = { ...baseState, combat: { ...baseState.combat, phase: 'initiative' } };
  assert.match(combatBlockReason(initState, hero, 'move', 6, 5) || '', /iniciativa/i);

  // Na vez de Eldrin, pode andar até moveMax, mas não durante animação de ataque nem além do limite.
  const heroTurn = {
    ...baseState,
    combat: {
      ...baseState.combat,
      turn: { miniId: 'hero', x: 5, z: 5, moveMax: 6, attacks: 0 },
    },
  };
  assert.equal(combatBlockReason(heroTurn, hero, 'move', 8, 5), null);
  assert.match(combatBlockReason(heroTurn, hero, 'move', 13, 5) || '', /Deslocamento máximo/i);

  const midAction = {
    ...heroTurn,
    combat: { ...heroTurn.combat, action: { stage: 'hit_roll' } },
  };
  assert.match(combatBlockReason(midAction, hero, 'move', 6, 5) || '', /aguarde/i);
});

test('combatMovementSummary acompanha casas usadas, restantes e limite atingido', () => {
  const hero = { id: 'hero', name: 'Eldrin', x: 5, z: 5, hp: 40, maxHp: 40, sceneId: 'vale' };
  const state = {
    activeSceneId: 'vale',
    miniatures: { hero },
    combat: {
      active: true,
      sceneId: 'vale',
      phase: 'turns',
      entries: [{ id: 'hero', miniId: 'hero' }],
      turn: { miniId: 'hero', x: 5, z: 5, moveMax: 6, attacks: 0 },
    },
  };

  assert.deepEqual(combatMovementSummary(state), {
    miniId: 'hero',
    originX: 5,
    originZ: 5,
    moveMax: 6,
    movesUsed: 0,
    movesLeft: 6,
    pct: 100,
    exhausted: false,
  });

  // Andou 4 casas em diagonal (Chebyshev = 4)
  hero.x = 9;
  hero.z = 7;
  const mid = combatMovementSummary(state);
  assert.equal(mid?.movesUsed, 4);
  assert.equal(mid?.movesLeft, 2);
  assert.equal(mid?.exhausted, false);

  // Chegou no limite de 6 casas
  hero.x = 11;
  hero.z = 5;
  const end = combatMovementSummary(state);
  assert.equal(end?.movesUsed, 6);
  assert.equal(end?.movesLeft, 0);
  assert.equal(end?.exhausted, true);
});

test('buildSpellShotPayload monta disparo válido no combate (alvo) e fora do combate (direção)', () => {
  const state = {
    activeSceneId: 'vale',
    scenes: { vale: { id: 'vale' } },
    tiles: {
      '2,2': { terrain: 'cobble', elevation: 0 },
      '6,2': { terrain: 'cobble', elevation: 0 },
    },
  };
  const mage = {
    id: 'mage-1',
    name: 'Eldrin',
    x: 2,
    z: 2,
    rotationY: Math.PI / 2,
    footprint: 1,
    scaleMultiplier: 1,
    sceneId: 'vale',
  };
  const dummy = {
    id: 'dummy-1',
    name: 'Boneco de Treino',
    x: 6,
    z: 2,
    rotationY: 0,
    footprint: 1,
    scaleMultiplier: 1,
    sceneId: 'vale',
  };

  // Disparo direcionado ao alvo em combate
  const targeted = buildSpellShotPayload(state, mage, 'fire', { target: dummy, charge: 1 });
  assert.equal(targeted.attackerId, 'mage-1');
  assert.equal(targeted.sceneId, 'vale');
  assert.equal(targeted.spell, 'fire');
  assert.equal(targeted.charge, 1);
  assert.ok(Math.abs(Math.hypot(...targeted.direction) - 1) < 0.001);
  assert.ok(targeted.direction[0] > 0.9, 'direção deve apontar em +X para o boneco');

  // Disparo livre fora de combate (à frente do personagem)
  const forward = buildSpellShotPayload(state, mage, 'wind', { charge: 0.85 });
  assert.equal(forward.spell, 'wind');
  assert.equal(forward.charge, 0.85);
  assert.ok(Math.abs(Math.hypot(...forward.direction) - 1) < 0.001);
  assert.ok(forward.direction[0] > 0.9, 'com rotationY = PI/2, deve lançar em +X');

  // Estatísticas coerentes para os 4 elementos
  assert.equal(SPELL_STATS.wind.range, 27);
  assert.equal(SPELL_STATS.fire.maxDamage, 16);
});

test('findInteractTarget permite recolher ave caída e capturar peixe boiando na água', () => {
  const actor = { id: 'hero', x: 5, z: 5, sceneId: 'vale' };
  const fallenBird = {
    id: 'drop-bird',
    name: 'Arara Rubra',
    x: 6.9,
    z: 5,
    sceneId: 'vale',
    isPropOnly: true,
    wildlifeDrop: { kind: 'bird', slot: 0, startX: 6.5, startY: 7.5, startZ: 5, droppedAt: 1000, fallMs: 900 },
    pickupItem: { kind: 'misc', wildlifeLoot: { kind: 'bird', name: 'Arara Rubra', huntingXp: 20, lootSummary: '', items: [] } },
  };
  const floatingFish = {
    id: 'drop-fish',
    name: 'Peixe da Baía',
    x: 5,
    z: 7.5,
    sceneId: 'vale',
    isPropOnly: true,
    wildlifeDrop: { kind: 'fish', slot: 0, startX: 5, startY: -0.1, startZ: 7.5, droppedAt: 1000, fallMs: 420 },
    pickupItem: { kind: 'misc', wildlifeLoot: { kind: 'fish', name: 'Peixe da Baía', huntingXp: 15, fishingXp: 15, lootSummary: '', items: [] } },
  };

  // Ave caída a 1.9c é alcançável para recolher
  const birdTarget = findInteractTarget({ actor, fallenBird }, actor, 'vale');
  assert.equal(birdTarget?.kind, 'pickup');
  assert.equal(birdTarget?.item.id, 'drop-bird');

  // Peixe boiando a 2.5c na água é alcançável da margem/píer
  const fishTarget = findInteractTarget({ actor, floatingFish }, actor, 'vale');
  assert.equal(fishTarget?.kind, 'pickup');
  assert.equal(fishTarget?.item.id, 'drop-fish');
});
