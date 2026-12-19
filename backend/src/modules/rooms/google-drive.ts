const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const SUPPORTED_ASSET_EXTENSIONS = new Set([
  'glb',
  'gltf',
  'stl',
  'obj',
  'png',
  'jpg',
  'jpeg',
  'webp',
]);

const MAX_FOLDER_COUNT = 100;
const FOLDER_FETCH_CONCURRENCY = 6;
const FOLDER_CACHE_TTL_MS = 5 * 60 * 1000;
const folderAssetCache = new Map<string, { expiresAt: number; assets: PublicDriveAsset[] }>();

export interface PublicDriveAsset {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
  path: string;
  url: string;
  anchorsFileId?: string;
  rigFileId?: string;
}

interface DriveFolderEntry {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
}

function cleanDriveId(value: string | undefined): string | null {
  const id = String(value || '').trim();
  return /^[a-zA-Z0-9_-]{10,}$/.test(id) ? id : null;
}

export function extractGoogleDriveFolderId(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (!/(^|\.)drive\.google\.com$/i.test(url.hostname)) return null;
    const match = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/i);
    return cleanDriveId(match?.[1]);
  } catch {
    return null;
  }
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (!/(^|\.)(drive\.google\.com|drive\.usercontent\.google\.com)$/i.test(url.hostname)) {
      return null;
    }
    const pathMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i);
    return cleanDriveId(pathMatch?.[1] || url.searchParams.get('id') || undefined);
  } catch {
    return null;
  }
}

export function googleDriveDownloadUrl(fileId: string): string {
  return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
}

function decodeDriveInitialData(encoded: string): unknown {
  // O Drive serializa o JSON como uma string JavaScript usando principalmente
  // escapes \xNN. Decodificar apenas escapes conhecidos evita usar eval().
  const decoded = encoded
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
    // O literal JavaScript do Drive também usa escapes como \=, válidos em JS
    // legado, mas inválidos em JSON. Mantém somente os escapes definidos no JSON.
    .replace(/\\([^"\\/bfnrtu])/g, '$1');
  return JSON.parse(decoded);
}

async function listPublicFolderEntries(folderId: string): Promise<DriveFolderEntry[]> {
  const response = await fetch(`https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}?hl=en`, {
    headers: {
      Accept: 'text/html',
      'User-Agent': 'RPG-Action-Drive-Importer/1.0',
    },
  });
  if (!response.ok) {
    throw new Error(`Google Drive respondeu HTTP ${response.status} ao abrir a pasta.`);
  }

  const html = await response.text();
  const match = html.match(/window\['_DRIVE_ivd'\]\s*=\s*'((?:\\.|[^'])*)'/s);
  if (!match) {
    throw new Error(
      'Não foi possível ler a pasta. Confirme no Google Drive: Compartilhar > Acesso geral > Qualquer pessoa com o link.',
    );
  }

  let payload: any;
  try {
    payload = decodeDriveInitialData(match[1]);
  } catch {
    throw new Error('O Google Drive retornou uma listagem em formato inesperado.');
  }

  const rows: unknown[] = Array.isArray(payload?.[0]) ? payload[0] : [];
  return rows
    .map((raw: any): DriveFolderEntry | null => {
      const id = cleanDriveId(raw?.[0]);
      const name = typeof raw?.[2] === 'string' ? raw[2].trim() : '';
      const mimeType = typeof raw?.[3] === 'string' ? raw[3] : '';
      const rawSize = Number(raw?.[13]);
      if (!id || !name || !mimeType) return null;
      return {
        id,
        name,
        mimeType,
        size: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : null,
      };
    })
    .filter((entry: DriveFolderEntry | null): entry is DriveFolderEntry => Boolean(entry));
}

function supportedAsset(entry: DriveFolderEntry): boolean {
  const ext = entry.name.split('.').pop()?.toLowerCase() || '';
  return SUPPORTED_ASSET_EXTENSIONS.has(ext);
}

/**
 * Percorre uma pasta pública do Drive sem baixar os modelos. Os arquivos só são
 * transferidos quando o usuário escolhe um item na interface.
 */
export async function listPublicGoogleDriveAssets(
  rawUrl: string,
  refresh = false,
): Promise<PublicDriveAsset[]> {
  const rootId = extractGoogleDriveFolderId(rawUrl);
  if (!rootId) {
    throw new Error('Informe um link válido de pasta do Google Drive.');
  }

  const cached = !refresh ? folderAssetCache.get(rootId) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.assets.map((asset) => ({ ...asset }));
  }

  const queue: Array<{ id: string; path: string }> = [{ id: rootId, path: '' }];
  const visited = new Set<string>();
  const assets: PublicDriveAsset[] = [];

  while (queue.length > 0) {
    if (visited.size >= MAX_FOLDER_COUNT) {
      throw new Error(`A pasta possui mais de ${MAX_FOLDER_COUNT} subpastas; limite a pasta compartilhada.`);
    }

    const batch = queue.splice(0, FOLDER_FETCH_CONCURRENCY).filter((folder) => {
      if (visited.has(folder.id)) return false;
      visited.add(folder.id);
      return true;
    });
    const listings = await Promise.all(
      batch.map(async (folder) => ({ folder, entries: await listPublicFolderEntries(folder.id) })),
    );

    for (const { folder, entries } of listings) {
      let anchorsFileId: string | undefined;
      let rigFileId: string | undefined;
      for (const entry of entries) {
        const lower = entry.name.toLowerCase();
        if (lower.endsWith('_anchors.json')) anchorsFileId = entry.id;
        else if (lower.endsWith('_rig.json')) rigFileId = entry.id;
      }
      for (const entry of entries) {
        const entryPath = folder.path ? `${folder.path}/${entry.name}` : entry.name;
        if (entry.mimeType === DRIVE_FOLDER_MIME) {
          queue.push({ id: entry.id, path: entryPath });
        } else if (supportedAsset(entry)) {
          assets.push({
            id: entry.id,
            name: entry.name,
            mimeType: entry.mimeType,
            size: entry.size,
            path: entryPath,
            url: `https://drive.google.com/file/d/${entry.id}/view`,
            ...(anchorsFileId ? { anchorsFileId } : {}),
            ...(rigFileId ? { rigFileId } : {}),
          });
        }
      }
    }
  }

  const sorted = assets.sort((a, b) => a.path.localeCompare(b.path, 'pt-BR', { numeric: true }));
  folderAssetCache.set(rootId, {
    expiresAt: Date.now() + FOLDER_CACHE_TTL_MS,
    assets: sorted.map((asset) => ({ ...asset })),
  });
  return sorted;
}
