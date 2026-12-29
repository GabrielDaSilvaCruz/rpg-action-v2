import type * as THREE from 'three';
import type { GLTFLoaderPlugin, GLTFParser } from 'three/addons/loaders/GLTFLoader.js';

// The master still edits one miniature per catalogue item. Only the renderer
// uses these derivatives, so exports and scene IDs keep the original GLB.
export function worldAssetPath(url: string): string | undefined {
  const match = /^\/models\/quaternius\/(nature|props|village|dungeon)\/([\w-]+)\.glb$/.exec(url);
  return match ? '/world/' + match[1] + '-' + match[2] + '.gltf' : undefined;
}

// Share decoding as well as GPU storage. The regular model cache owns the
// lifetime of these textures and signals disposal when the last model leaves.
type MaterialDef = {
  pbrMetallicRoughness?: { baseColorTexture?: { index: number } };
  emissiveTexture?: { index: number };
};

const atlases = new Map<string, Promise<THREE.Texture>>();

export function worldTextures(parser: GLTFParser): GLTFLoaderPlugin {
  const plugin: GLTFLoaderPlugin = { name: 'worldTextures' };
  if (parser.options.path !== '/world/') return plugin;
  plugin.loadTexture = index => {
    const { textures, images, samplers, materials } = parser.json;
    const { source, sampler } = textures[index];
    const name = images[source].name;
    if (!/^atlas-[a-f0-9]{24}$/.test(name)) return null;
    const srgb = materials.some((m: MaterialDef) =>
      m.pbrMetallicRoughness?.baseColorTexture?.index === index || m.emissiveTexture?.index === index);
    const key = JSON.stringify([name, samplers?.[sampler], srgb]);
    const active = atlases.get(key);
    if (active) return active;

    const request = parser.loadTexture(index).then(texture => {
      if (!texture) throw new Error('Textura indisponível: ' + name);
      texture.addEventListener('dispose', () => atlases.delete(key));
      return texture;
    }).catch(error => {
      atlases.delete(key);
      throw error;
    });
    atlases.set(key, request);
    return request;
  };
  return plugin;
}

export async function prewarmWorldModel(url: string) {
  const response = await fetch(url);
  if (!response.ok) return;
  const model = await response.json();
  const files: { uri: string }[] = [...model.buffers, ...(model.images ?? [])];
  await Promise.all(files.map(async file => {
    const res = await fetch('/world/' + file.uri, { cache: 'force-cache' });
    if (res.ok) await res.blob();
  }));
}
