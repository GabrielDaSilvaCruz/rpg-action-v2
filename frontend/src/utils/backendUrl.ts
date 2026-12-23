/**
 * Resolves HTTP API and WebSocket URLs between Frontend (Next.js) and Backend (NestJS).
 */
function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function getConfiguredBackendOrigin(): string {
  const nextUrl = typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_BACKEND_URL : undefined;
  const windowUrl =
    typeof window !== 'undefined'
      ? (window as Window & { __BACKEND_URL__?: string }).__BACKEND_URL__
      : undefined;
  const configuredOrigin = (windowUrl || nextUrl || '').trim();
  const gatewayPort =
    (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_GATEWAY_PORT : undefined) || '8080';

  if (typeof window !== 'undefined') {
    const externalHost =
      !isLocalHostname(window.location.hostname) || window.location.port === gatewayPort;
    if (externalHost) {
      if (configuredOrigin) {
        try {
          const configuredHostname = new URL(configuredOrigin).hostname;
          if (!isLocalHostname(configuredHostname)) {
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
  const explicitWsUrl =
    typeof process !== 'undefined' ? (process.env?.NEXT_PUBLIC_WS_URL || '').trim() : '';
  if (explicitWsUrl) {
    if (typeof window !== 'undefined') {
      const gatewayPort =
        (typeof process !== 'undefined' ? process.env?.NEXT_PUBLIC_GATEWAY_PORT : undefined) || '8080';
      const externalHost =
        !isLocalHostname(window.location.hostname) || window.location.port === gatewayPort;
      if (externalHost) {
        try {
          const wsHostname = new URL(explicitWsUrl).hostname;
          if (!isLocalHostname(wsHostname)) {
            return `${explicitWsUrl.replace(/\/+$/, '')}${cleanPath}`;
          }
        } catch {
          return `${explicitWsUrl.replace(/\/+$/, '')}${cleanPath}`;
        }
      } else {
        return `${explicitWsUrl.replace(/\/+$/, '')}${cleanPath}`;
      }
    } else {
      return `${explicitWsUrl.replace(/\/+$/, '')}${cleanPath}`;
    }
  }
  const origin = getConfiguredBackendOrigin();
  if (origin) {
    const wsOrigin = origin.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
    return `${wsOrigin}${cleanPath}`;
  }
  const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3001';
  return `${proto}//${host}${cleanPath}`;
}
