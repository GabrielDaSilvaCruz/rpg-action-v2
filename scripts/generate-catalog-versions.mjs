#!/usr/bin/env node
// Gera frontend/src/utils/catalogAssetVersions.ts com uma versao (mtime+tamanho)
// para cada GLB/preview do catalogo ../rpg-objetos-3d. O frontend anexa ?v=<versao>
// ao baixar esses arquivos, entao modelos regenerados (ex.: ondas Hunyuan3D PBR)
// aparecem no jogo mesmo com o Cache-Control de 30 dias do nginx.
//
// Uso: node scripts/generate-catalog-versions.mjs [caminho_do_catalogo]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalogDir = path.resolve(process.argv[2] || path.join(repoRoot, '..', 'rpg-objetos-3d'));
const outFile = path.join(repoRoot, 'frontend', 'src', 'utils', 'catalogAssetVersions.ts');
const roots = ['characters', 'scenarios', 'lod', 'previews'];
const exts = /\.(glb|gltf|bin|png|jpe?g|webp)$/i;

if (!fs.existsSync(catalogDir)) {
  console.error(`Catalogo nao encontrado: ${catalogDir}`);
  process.exit(1);
}

const versions = {};
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (exts.test(entry.name)) {
      const st = fs.statSync(full);
      const rel = path.relative(catalogDir, full).split(path.sep).join('/');
      versions[rel] = `${Math.floor(st.mtimeMs).toString(36)}${st.size.toString(36)}`;
    }
  }
}
for (const root of roots) {
  const dir = path.join(catalogDir, root);
  if (fs.existsSync(dir)) walk(dir);
}

const sorted = Object.fromEntries(Object.entries(versions).sort(([a], [b]) => a.localeCompare(b)));
const body =
  '// Arquivo gerado por scripts/generate-catalog-versions.mjs — nao editar a mao.\n' +
  '// Rode o script de novo sempre que modelos/previews do catalogo forem atualizados.\n' +
  `export const CATALOG_ASSET_VERSIONS: Record<string, string> = ${JSON.stringify(sorted, null, 2)};\n`;

let previous = '';
try {
  previous = fs.readFileSync(outFile, 'utf8');
} catch {
  // primeira geracao
}
const prevMap = {};
for (const m of previous.matchAll(/^\s+"([^"]+)": "([^"]+)",?$/gm)) prevMap[m[1]] = m[2];
const changed = Object.keys(sorted).filter((k) => prevMap[k] !== sorted[k]);

fs.writeFileSync(outFile, body);
console.log(`✅ ${Object.keys(sorted).length} arquivos versionados -> ${path.relative(repoRoot, outFile)}`);
if (previous) {
  console.log(`🔄 ${changed.length} alterados desde a ultima geracao`);
  for (const k of changed.filter((k) => k.startsWith('characters/'))) console.log(`   - ${k}`);
}
