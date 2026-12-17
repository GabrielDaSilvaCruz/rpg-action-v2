import { CATALOG_ASSET_VERSIONS } from './catalogAssetVersions';

const CATALOG_PREFIX = '/catalog-assets/';

/**
 * Anexa ?v=<versao> a URLs do catalogo para furar o cache HTTP (30 dias no nginx)
 * quando um modelo/preview e regenerado. A URL "canonica" salva nas salas nao muda.
 */
export function withCatalogVersion(url: string): string;
export function withCatalogVersion(url: string | undefined): string | undefined;
export function withCatalogVersion(url: string | undefined): string | undefined {
  if (!url || !url.startsWith(CATALOG_PREFIX) || /[?#]/.test(url)) return url;
  let rel = url.slice(CATALOG_PREFIX.length);
  try {
    rel = decodeURIComponent(rel);
  } catch {
    // mantem como esta
  }
  const version = CATALOG_ASSET_VERSIONS[rel];
  return version ? `${url}?v=${version}` : url;
}
