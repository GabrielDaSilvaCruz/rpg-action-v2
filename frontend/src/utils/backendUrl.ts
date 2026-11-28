/**
 * Resolves HTTP API and WebSocket URLs between Frontend (Next.js) and Backend (NestJS).
 */
function getConfiguredBackendOrigin(): string {
  const nextUrl = typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_BACKEND_URL : undefined;
  const windowUrl =
    typeof window !== 'undefined'
      ? (window as Window & { __BACKEND_URL__?: string }).__BACKEND_URL__
      : undefined;
  const configuredOrigin = (windowUrl || nextUrl || '').trim();

  if (typeof window !== 'undefined') {
    const externalHost =
      (window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1' &&
        window.location.hostname !== '[::1]') ||
      window.location.port === '8080';
    if (externalHost) {
      if (configuredOrigin) {
        try {
          const configuredHostname = new URL(configuredOrigin).hostname;
          if (
            configuredHostname !== 'localhost' &&
            configuredHostname !== '127.0.0.1' &&
            configuredHostname !== '[::1]'
          ) {
            return configuredOrigin.replace(/\/+$/, '');
          }
        } catch {
          return configuredOrigin.replace(/\/+$/, '');
        }
      }
      return '';
    }
  }
  const raw = configuredOrigin || 'http://localhost:3001';
  return raw.replace(/\/+$/, '');
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getConfiguredBackendOrigin();
  return origin ? `${origin}${cleanPath}` : cleanPath;
}

export function wsUrl(pathWithQuery: string): string {
  const cleanPath = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  const origin = getConfiguredBackendOrigin();
  if (origin) {
    const wsOrigin = origin.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
    return `${wsOrigin}${cleanPath}`;
  }
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3001';
  return `${proto}//${host}${cleanPath}`;
}
