import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks } from './models.mjs';

const {
  detectSkillLevelUps,
  getSkillLevelFromXp,
  getSkillStatuses,
  getTotalSkillLevel,
  xpForSkillLevel,
} = await import('../src/utils/skills.ts');
const { getInventoryItemPreviewUrl } = await import('../src/utils/assetCatalog.ts');
const { audioSynth, resolveMeleeWeaponStyle } = await import('../src/engine/audioSynth.ts');
const {
  ambientSoundscape,
  getEnvironmentAudioProfile,
  proximityFactor,
} = await import('../src/engine/ambientSoundscape.ts');
const {
  AUDIO_MIXER_PRESETS,
  DEFAULT_AUDIO_SETTINGS,
  getAudioSettings,
  subscribeAudioSettings,
  updateAudioSettings,
} = await import('../src/utils/audioSettings.ts');
hooks.deregister();

test('sistema de skills calcula níveis, progresso e detecta Level Up corretamente', () => {
  assert.equal(xpForSkillLevel(1), 0);
  assert.equal(xpForSkillLevel(2), 30);
  assert.equal(xpForSkillLevel(3), 75);
  assert.equal(getSkillLevelFromXp(0), 1);
  assert.equal(getSkillLevelFromXp(29), 1);
  assert.equal(getSkillLevelFromXp(30), 2);
  assert.equal(getSkillLevelFromXp(75), 3);

  const statuses = getSkillStatuses({ fishingXp: 45, huntingXp: 150 });
  const fishing = statuses.find((s) => s.key === 'fishing');
  const hunting = statuses.find((s) => s.key === 'hunting');
  assert.equal(fishing?.level, 2);
  assert.ok(fishing && fishing.progressRatio > 0.3 && fishing.progressRatio < 0.4);
  assert.equal(hunting?.level, 4);
  assert.ok(getTotalSkillLevel({ fishingXp: 45, huntingXp: 150 }) >= 10);

  const levelUps = detectSkillLevelUps(
    { fishingXp: 20, miningXp: 10 },
    { fishingXp: 35, miningXp: 20 }
  );
  assert.equal(levelUps.length, 1);
  assert.equal(levelUps[0].key, 'fishing');
  assert.equal(levelUps[0].previousLevel, 1);
  assert.equal(levelUps[0].newLevel, 2);
});

test('getInventoryItemPreviewUrl resolve imagens .webp válidas para itens da mochila, hotbar e loja', () => {
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Espada Longa', kind: 'weapon', weaponId: 'sword_iron' }),
    '/ui/weapons/sword_iron.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Escudo Solar', kind: 'shield', weaponId: 'shield_sun' }),
    '/ui/relics/shield_sun.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Capa Astral', kind: 'armor', armorPatch: { capeStyle: 'astral' } }),
    '/ui/capes/astral.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Armadura Solar', kind: 'armor', armorPatch: { regalia: 'sun' } }),
    '/ui/armor/sun.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Poção de Vida', kind: 'potion_hp' }),
    '/ui/catalog/q-item-potion-hp.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: '6 Flechas de Caça', kind: 'misc' }),
    '/ui/relics/arrow_skull.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Salmão Ancestral', kind: 'misc' }),
    '/ui/catalog/proc-fish-basket.webp'
  );
  assert.equal(
    getInventoryItemPreviewUrl({ name: 'Carne de Ave', kind: 'misc' }),
    '/ui/catalog/ambient-birds.webp'
  );
});

test('paisagem sonora ambiente e SFX de natureza/mineração/fogueira funcionam com segurança', () => {
  const sunny = getEnvironmentAudioProfile('sunny');
  const night = getEnvironmentAudioProfile('starry');
  const storm = getEnvironmentAudioProfile('hurricane');
  const indoor = getEnvironmentAudioProfile('interior-wood');
  const volcano = getEnvironmentAudioProfile('volcano');

  assert.ok(sunny.birdsRate > 0 && sunny.cricketsRate === 0);
  assert.ok(night.cricketsRate > 0 && night.owlRate > 0 && night.birdsRate === 0);
  assert.ok(storm.rainGain > 0 && storm.windGain > sunny.windGain);
  assert.ok(indoor.indoor && indoor.birdsRate === 0 && indoor.rainGain === 0);
  assert.ok(volcano.lavaGain > 0);

  assert.equal(proximityFactor(0.5, 1.8, 13.5), 1);
  assert.equal(proximityFactor(20, 1.8, 13.5), 0);
  assert.ok(proximityFactor(6, 1.8, 13.5) > 0 && proximityFactor(6, 1.8, 13.5) < 1);

  // Garante notificação de mute e execução segura sem AudioContext em ambiente headless
  let muteNotified = false;
  const unsub = audioSynth.onMuteChange((m) => {
    muteNotified = m;
  });
  audioSynth.muted = true;
  assert.equal(muteNotified, true);
  audioSynth.muted = false;
  assert.equal(muteNotified, false);
  unsub();

  assert.doesNotThrow(() => {
    audioSynth.playBirdSong({ x: 3, y: 5, z: 4 }, 'sabia');
    audioSynth.playFireCrackle({ x: 2, y: 0.5, z: 2 }, 1, true);
    audioSynth.playRoastSizzle({ x: 2, y: 0.5, z: 2 });
    audioSynth.playMiningHit({ x: 5, y: 0.8, z: 5 }, 2, false);
    audioSynth.playMiningHit({ x: 5, y: 0.8, z: 5 }, 4, true);
    audioSynth.playWaterSplash({ x: 1, y: 0.2, z: 6 }, 'medium');
    audioSynth.playFishingCast({ x: 1, y: 1.2, z: 5 });
    audioSynth.playForageRustle({ x: 4, y: 1, z: 4 });
    audioSynth.playAnvilForge({ x: 6, y: 0.9, z: 3 });
    audioSynth.playCoinChime();
    audioSynth.playBowNock({ x: 1, y: 1.3, z: 1 }, false);
    audioSynth.playBowDraw({ x: 1, y: 1.3, z: 1 }, false);
    audioSynth.playBowDraw({ x: 1, y: 1.3, z: 1 }, true);
    audioSynth.playBowRelease({ x: 1, y: 1.3, z: 1 }, 0.85);
    audioSynth.playArrowHit({ x: 5, y: 1.0, z: 5 }, 'flesh');
    audioSynth.playArrowHit({ x: 5, y: 1.0, z: 5 }, 'wood');
    audioSynth.playArrowHit({ x: 5, y: 1.0, z: 5 }, 'stone');
    audioSynth.playMeleeStrike({ x: 1, y: 1.2, z: 1 }, { x: 2, y: 1.0, z: 1 }, 'sword', 'flesh');
    audioSynth.playMeleeStrike({ x: 1, y: 1.2, z: 1 }, { x: 2, y: 1.0, z: 1 }, 'axe', 'wood');
    audioSynth.playWeaponSheath({ x: 1, y: 1.1, z: 1 }, true);
    audioSynth.playWeaponSheath({ x: 1, y: 1.1, z: 1 }, false);
    audioSynth.playJump({ x: 1, y: 1.0, z: 1 });
    audioSynth.playLand({ x: 1, y: 0.1, z: 1 }, 'grass');
    audioSynth.playRoll({ x: 1, y: 1.0, z: 1 });
    audioSynth.playFishingBite({ x: 2, y: 0.2, z: 5 });
    audioSynth.playFishingReel({ x: 2, y: 0.2, z: 5 });
    audioSynth.playConsume({ x: 1, y: 1.1, z: 1 }, true);
    audioSynth.playConsume({ x: 1, y: 1.1, z: 1 }, false);
    audioSynth.playKnifeCut({ x: 1, y: 0.9, z: 1 });
    assert.equal(resolveMeleeWeaponStyle('Espada Longa', 'sword_iron'), 'sword');
    assert.equal(resolveMeleeWeaponStyle('Machado de Batalha', 'axe_battle'), 'axe');
    assert.equal(resolveMeleeWeaponStyle('Adaga Curva', 'dagger_curved'), 'dagger');
    assert.equal(resolveMeleeWeaponStyle('Martelo de Guerra', 'hammer_war'), 'hammer');
    assert.equal(resolveMeleeWeaponStyle('Lança', 'spear'), 'spear');
    assert.equal(resolveMeleeWeaponStyle('Mordida', undefined), 'unarmed');
    const manifest = audioSynth.getSfxManifest();
    assert.ok(manifest && typeof manifest === 'object' && Array.isArray(manifest.ambient.birds));
    assert.ok(Array.isArray(manifest.actions.miningHit) && Array.isArray(manifest.actions.swordHit));
    assert.ok(Array.isArray(manifest.actions.bowDraw) && Array.isArray(manifest.actions.bowRelease));
    ambientSoundscape.update({
      environment: 'sunny',
      active: true,
      listener: { x: 0, y: 1.6, z: 0 },
      nearestFire: { x: 2, y: 0.5, z: 2, strength: 1, roasting: true },
      nearestFireDist: 2.8,
      nearestWater: { x: 4, y: 0.2, z: 1 },
      nearestWaterDist: 4.1,
      birds: [{ x: 3, y: 6, z: 5 }],
      hasFoliage: true,
    });
  });
});

test('mixer de áudio (ESC) controla volumes independentes e setListener é seguro em movimento rápido', () => {
  const initial = { ...getAudioSettings() };
  let lastNotified = null;
  const unsub = subscribeAudioSettings((next) => {
    lastNotified = next;
  });
  try {
    const updated = updateAudioSettings({ ambient: 0.2, music: -0.5, sfx: 1.8, voices: 0.4 });
    assert.equal(updated.ambient, 0.2);
    assert.equal(updated.music, 0);
    assert.equal(updated.sfx, 1);
    assert.equal(updated.voices, 0.4);
    assert.deepEqual(lastNotified, updated);

    assert.equal(AUDIO_MIXER_PRESETS.no_music.values.music, 0);
    assert.ok(AUDIO_MIXER_PRESETS.quiet_night.values.ambient < AUDIO_MIXER_PRESETS.balanced.values.ambient);
    assert.ok(DEFAULT_AUDIO_SETTINGS.master > 0 && DEFAULT_AUDIO_SETTINGS.ambient > 0);

    // Movimentação contínua rápida, giro brusco de 180° e valores inválidos nunca devem quebrar
    assert.doesNotThrow(() => {
      for (let i = 0; i < 30; i += 1) {
        audioSynth.setListener(i * 0.25, 1.6, i * 0.1, 0, 1);
      }
      audioSynth.setListener(8, 1.6, 3, 0, -1);
      audioSynth.setListener(Number.NaN, 1.6, 3, 0, 1);
      assert.ok(Number.isFinite(audioSynth.distanceTo({ x: 10, y: 1.6, z: 3 })));
    });
  } finally {
    unsub();
    updateAudioSettings(initial);
  }
});
