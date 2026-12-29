// No backend, execute com node --test tests/npcMining.test.cjs
require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { isMiningRockMini } = require('../src/modules/rooms/npc-ai/npc-ai.controller');

const baseProp = {
  id: 'p1',
  x: 10,
  z: 10,
  rotationY: 0,
  footprint: 1,
  scaleMultiplier: 1,
  ownerName: '__GM__',
  isPropOnly: true,
};

test('nunca classifica fogueiras, braseiros de ferro, lareiras, cercas ou tesouros como veios mineráveis', () => {
  assert.equal(
    isMiningRockMini({
      ...baseProp,
      name: 'Braseiro de Ferro Aceso',
      assetId: 'cat:proc-brazier',
      assetName: 'Braseiro de Ferro Aceso',
    }),
    false
  );
  assert.equal(
    isMiningRockMini({
      ...baseProp,
      name: 'Fogueira do Caçador',
      assetId: 'cat:proc-brazier',
      assetName: 'Braseiro de Ferro Aceso',
      adventureStation: { kind: 'campfire' },
    }),
    false
  );
  assert.equal(
    isMiningRockMini({
      ...baseProp,
      name: 'Lareira de Pedra Acesa',
      assetId: 'cat:proc-fireplace',
      adventureStation: { kind: 'campfire' },
    }),
    false
  );
  assert.equal(
    isMiningRockMini({
      ...baseProp,
      name: 'Grade Ornamental de Ferro',
      assetId: 'cat:q-home-fence-iron',
    }),
    false
  );
  assert.equal(
    isMiningRockMini({
      ...baseProp,
      name: 'Gaiola de Ferro',
      assetId: 'cat:q-dungeon-cage',
    }),
    false
  );
  assert.equal(
    isMiningRockMini({
      ...baseProp,
      name: 'Tesouro: 50 Moedas de Ouro',
      assetId: 'cat:q-item-coins-50',
      pickupItem: { kind: 'coins', coins: 50 },
    }),
    false
  );
});

test('reconhece veios de minério e rochas mineráveis respeitando respawn', () => {
  const now = 1000000;
  assert.equal(
    isMiningRockMini(
      {
        ...baseProp,
        name: 'Veio de Ferro Norte',
        assetId: 'cat:q-nature-rock-2',
        adventureStation: { kind: 'mining', remaining: 8 },
      },
      now
    ),
    true
  );
  assert.equal(
    isMiningRockMini(
      {
        ...baseProp,
        name: 'Veio de Ferro Norte',
        assetId: 'cat:q-nature-rock-2',
        adventureStation: { kind: 'mining', remaining: 0, respawnsAt: now + 30000 },
      },
      now
    ),
    false
  );
  assert.equal(
    isMiningRockMini(
      {
        ...baseProp,
        name: 'Rocha Grande',
        assetId: 'cat:q-nature-rock-1',
      },
      now
    ),
    true
  );
});
