#!/usr/bin/env node
/**
 * Sincroniza automaticamente arquivos reais de áudio (.mp3, .ogg, .wav, .m4a)
 * colocados em `public/sfx/ambient/` e `public/sfx/actions/` para `public/sfx/manifest.json`.
 *
 * Aceita nomes em português ou inglês (ex.: `fogueira.mp3` ou `campfire.mp3`,
 * `passaro-1.mp3` ou `bird-1.mp3`, `picareta.mp3` ou `mining-hit.mp3`, etc.).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sfxDir = path.resolve(__dirname, '../public/sfx');
const ambientDir = path.join(sfxDir, 'ambient');
const actionsDir = path.join(sfxDir, 'actions');
const manifestPath = path.join(sfxDir, 'manifest.json');

const AUDIO_EXT = /\.(mp3|ogg|wav|m4a)$/i;

function listAudioFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => AUDIO_EXT.test(f) && !f.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function normalizeName(file) {
  return file
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const manifest = {
  ambient: {
    forestDay: null,
    nightCrickets: null,
    rainStorm: null,
    riverWater: null,
    campfireLoop: null,
    birds: [],
  },
  actions: {
    miningHit: [],
    miningBreak: [],
    swordSwing: [],
    swordHit: [],
    axeHit: [],
    woodHit: [],
    swordDraw: [],
    swordSheath: [],
    bowDraw: [],
    bowRelease: [],
    arrowHit: [],
    waterSplash: [],
    anvilForge: [],
    roastSizzle: [],
    forageRustle: [],
    coins: [],
  },
};

for (const file of listAudioFiles(ambientDir)) {
  const n = normalizeName(file);
  const url = `/sfx/ambient/${encodeURIComponent(file)}`;
  if (/^(bird|passar|ave|chirp|songbird)/.test(n)) {
    manifest.ambient.birds.push(url);
  } else if (/campfire|fogueira|brasa|lareira|fireplace|fire/.test(n)) {
    if (!manifest.ambient.campfireLoop) manifest.ambient.campfireLoop = url;
  } else if (/river|rio|agua|water|stream|creek|mar|ocean|cachoeira/.test(n)) {
    if (!manifest.ambient.riverWater) manifest.ambient.riverWater = url;
  } else if (/rain|chuva|storm|tempestade|thunder/.test(n)) {
    if (!manifest.ambient.rainStorm) manifest.ambient.rainStorm = url;
  } else if (/night|noite|cricket|grilo|coruja|owl/.test(n)) {
    if (!manifest.ambient.nightCrickets) manifest.ambient.nightCrickets = url;
  } else if (/forest|floresta|nature|natureza|mata|dia|day|woods/.test(n)) {
    if (!manifest.ambient.forestDay) manifest.ambient.forestDay = url;
  }
}

for (const file of listAudioFiles(actionsDir)) {
  const n = normalizeName(file);
  const url = `/sfx/actions/${encodeURIComponent(file)}`;
  if (/mining-break|rock-break|rocha-quebr|pedra-quebr|desmoron/.test(n)) {
    manifest.actions.miningBreak.push(url);
  } else if (/mining|pickaxe|picareta|pedra|rock|stone/.test(n)) {
    manifest.actions.miningHit.push(url);
  } else if (/sword-draw|sacar|bainha|unsheath/.test(n)) {
    manifest.actions.swordDraw.push(url);
  } else if (/sword-sheath|guardar|sheath/.test(n)) {
    manifest.actions.swordSheath.push(url);
  } else if (/sword-swing|swing|whoosh|espada-corte|corte-ar/.test(n)) {
    manifest.actions.swordSwing.push(url);
  } else if (/axe|machado|hammer|martelo/.test(n)) {
    manifest.actions.axeHit.push(url);
  } else if (/wood|madeira|boneco|dummy/.test(n)) {
    manifest.actions.woodHit.push(url);
  } else if (/sword|espada|blade|slash|lamin|clash/.test(n)) {
    manifest.actions.swordHit.push(url);
  } else if (/bow-draw|arco-pux|puxar-arco|draw/.test(n)) {
    manifest.actions.bowDraw.push(url);
  } else if (/bow-release|bow-shoot|arco-disp|arco-tiro|bow/.test(n)) {
    manifest.actions.bowRelease.push(url);
  } else if (/arrow|flecha/.test(n)) {
    manifest.actions.arrowHit.push(url);
  } else if (/splash|respingo|mergulho|pesca/.test(n)) {
    manifest.actions.waterSplash.push(url);
  } else if (/anvil|bigorna|forja|forge|blacksmith/.test(n)) {
    manifest.actions.anvilForge.push(url);
  } else if (/sizzle|chiado|assar|roast|frit/.test(n)) {
    manifest.actions.roastSizzle.push(url);
  } else if (/forage|folha|bush|arbusto|colher/.test(n)) {
    manifest.actions.forageRustle.push(url);
  } else if (/coin|moeda|gold|ouro/.test(n)) {
    manifest.actions.coins.push(url);
  }
}

fs.mkdirSync(ambientDir, { recursive: true });
fs.mkdirSync(actionsDir, { recursive: true });
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

const ambientCount =
  Number(Boolean(manifest.ambient.forestDay)) +
  Number(Boolean(manifest.ambient.nightCrickets)) +
  Number(Boolean(manifest.ambient.rainStorm)) +
  Number(Boolean(manifest.ambient.riverWater)) +
  Number(Boolean(manifest.ambient.campfireLoop)) +
  manifest.ambient.birds.length;
const actionCount = Object.values(manifest.actions).reduce((acc, list) => acc + list.length, 0);
console.log(
  `[sync-sfx] manifest.json atualizado: ${ambientCount} som(ns) ambiente(s), ${actionCount} som(ns) de ação.`
);
