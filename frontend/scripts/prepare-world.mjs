// Compile only the bundled scenery. Saved maps, uploads and the original GLBs
// keep their permanent URLs and can still be exported as standalone files.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO, Logger, Verbosity, PropertyType } from '@gltf-transform/core';
import { clearNodeParent, dedup, join } from '@gltf-transform/functions';
import sharp from 'sharp';

const src = fileURLToPath(new URL('../public/models/quaternius/', import.meta.url));
const out = fileURLToPath(new URL('../public/world/', import.meta.url));
const io = new NodeIO().setLogger(new Logger(Verbosity.WARN));
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 24);
const images = new Map();
let original = 0, packed = 0, count = 0;

async function atlas(texture) {
  const bytes = texture.getImage();
  const key = hash(bytes);
  if (!images.has(key)) {
    // Match the renderer's existing 512px limit. Keep alpha and normal maps lossless.
    const png = texture.getMimeType() === 'image/png';
    const image = sharp(bytes);
    const { width, height } = await image.metadata();
    const data = Math.max(width, height) <= 512 ? bytes :
      await image.resize(512, 512, { fit: 'inside' }).toBuffer();
    const name = 'atlas-' + hash(data);
    const uri = name + (png ? '.png' : '.jpg');
    await writeFile(out + uri, data);
    images.set(key, { name, uri });
    packed += data.length;
  }
  const { name, uri } = images.get(key);
  texture.setName(name).setURI(uri).setImage(null);
}

async function batchHouse(doc) {
  // The door pivot is used to seal the doorway. Keep the whole subtree
  // intact. The roof and chimney must disappear independently of the walls.
  const fixed = new Set();
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh()) continue;
    if (/^(piv_)?(Door|Roof|Prop_Chimney)/i.test(node.getName())) continue;
    clearNodeParent(node);
    fixed.add(node);
  }
  await doc.transform(join({ filter: node => fixed.has(node) }));
}

await mkdir(out, { recursive: true });
for (const folder of ['village', 'nature', 'props', 'dungeon']) {
  for (const file of (await readdir(src + folder)).sort()) {
    if (!file.endsWith('.glb')) continue;
    const bytes = await readFile(src + folder + '/' + file);
    original += bytes.length;
    const doc = await io.readBinary(bytes);
    await doc.transform(dedup({ propertyTypes: [PropertyType.TEXTURE, PropertyType.MATERIAL] }));
    if (file.startsWith('house_')) await batchHouse(doc);
    const base = folder + '-' + file.slice(0, -4);
    for (const texture of doc.getRoot().listTextures()) await atlas(texture);
    const { json, resources } = await io.writeJSON(doc, { basename: base });
    for (const [i, image] of (json.images ?? []).entries()) {
      image.uri = doc.getRoot().listTextures()[i].getURI();
    }
    for (const buffer of json.buffers) {
      const data = resources[buffer.uri];
      buffer.uri = hash(data) + '.bin';
      await writeFile(out + buffer.uri, data);
      packed += data.length;
    }
    const text = JSON.stringify(json);
    await writeFile(out + base + '.gltf', text);
    packed += Buffer.byteLength(text);
    count++;
  }
}
console.log(`Cenário pronto com ${count} modelos e ${images.size} texturas. ${(original/1e6).toFixed(1)} MB → ${(packed/1e6).toFixed(1)} MB.`);
