import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import ts from 'typescript';

// Carrega os módulos TypeScript com a mesma resolução sem extensão usada no frontend.
const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts')) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', shortCircuit: true, source: outputText };
  },
});
export const { normalizeAndDimensionModel } = await import('../src/engine/modelNormalizer.ts');
const { assembleQuaterniusCharacter, getRaceUrl } = await import('../src/engine/modularCharacter.ts');
// Usa as malhas, o esqueleto e os clipes reais sem decodificar texturas no Node.
const loader = new GLTFLoader();
loader.register(() => ({ name: 'noImages', loadTexture: async () => new THREE.Texture() }));
export async function load(url) {
  const bytes = readFileSync(new URL('../public' + url, import.meta.url));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  gltf.scene.userData.animations = gltf.animations;
  return gltf.scene;
}

export async function hero(race, outfit = 'ranger') {
  const url = getRaceUrl(race);
  const raw = await assembleQuaterniusCharacter(await load(url), {
    race, torso: outfit, legs: outfit, arms: outfit, boots: outfit, hair: 'none',
    skinTone: null, rightHandWeapon: 'none', leftHandWeapon: 'none', belts: false,
  }, url, load);
  const { normalizedRoot: visual } = normalizeAndDimensionModel(raw, {
    footprint: 1, scaleMultiplier: 1, showBase: true, finish: 'original',
  });
  const body = new THREE.Group();
  body.add(visual);
  return { body, visual, ctl: visual.userData.animControl };
}

export { hooks };
