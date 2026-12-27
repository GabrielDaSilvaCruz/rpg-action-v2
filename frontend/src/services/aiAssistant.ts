import { apiUrl } from '../utils/backendUrl';

export type AiProviderId =
  | 'ollama'
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'groq'
  | 'openrouter'
  | 'kafox'
  | 'openai-compatible';
export type AiTaskId = 'session' | 'scenario' | 'character-sheet' | 'rig-map';
export type AiChatRole = 'user' | 'assistant';

export interface AiChatMessage {
  role: AiChatRole;
  content: string;
  imageDataUrl?: string;
}

export interface AiProviderSettings {
  provider: AiProviderId;
  model: string;
  baseUrl: string | null;
  configured: boolean;
}

export interface AiAccount {
  id: string;
  email: string;
  name: string;
}

interface AuthResponse {
  user: AiAccount;
  token: string;
}

async function requestJson<T>(
  path: string,
  token: string | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  body?: unknown
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error(
      `Não foi possível acessar ${apiUrl(path)}. Verifique se o backend está ativo e se o CORS permite esta origem.`
    );
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    if (response.ok) {
      throw new Error('O servidor retornou uma resposta inválida.');
    }
    data = null;
  }
  if (!response.ok) {
    const responseMessage =
      typeof data === 'object' && data !== null && 'message' in data ? data.message : null;
    const fallback =
      response.status === 504
        ? 'Tempo esgotado aguardando a IA (HTTP 504). Tente novamente ou use um modelo mais rápido.'
        : response.status === 502 || response.status === 503
          ? `Serviço indisponível (HTTP ${response.status}). Verifique se o backend está rodando.`
          : response.status === 413
            ? 'Contexto grande demais para o servidor (HTTP 413).'
            : `A solicitação não foi concluída (HTTP ${response.status}).`;
    const message =
      typeof responseMessage === 'string'
        ? responseMessage
        : Array.isArray(responseMessage) && responseMessage.every((item) => typeof item === 'string')
          ? responseMessage.join(' ')
          : fallback;
    throw new Error(message);
  }
  if (data === null) {
    throw new Error('O servidor retornou uma resposta vazia.');
  }
  return data as T;
}

export function loginAiAccount(email: string, password: string): Promise<AuthResponse> {
  return requestJson('/api/auth/login', null, 'POST', { email, password });
}

export function registerAiAccount(
  name: string,
  email: string,
  password: string
): Promise<AuthResponse> {
  return requestJson('/api/auth/register', null, 'POST', { name, email, password });
}

export interface OllamaStatus {
  enabled: boolean;
  online: boolean;
  activeModel: string;
  models: string[];
  embedModel: string;
  hasEmbedModel: boolean;
}

export function getOllamaStatus(token: string): Promise<OllamaStatus> {
  return requestJson('/api/ai/ollama/status', token, 'GET');
}

export function getAiProviderSettings(token: string): Promise<AiProviderSettings[]> {
  return requestJson('/api/ai/settings', token, 'GET');
}

export function saveAiProviderSettings(
  token: string,
  settings: {
    provider: AiProviderId;
    model: string;
    apiKey?: string;
    baseUrl?: string;
  }
): Promise<AiProviderSettings> {
  return requestJson('/api/ai/settings', token, 'PUT', settings);
}

export function deleteAiProviderSettings(
  token: string,
  provider: AiProviderId
): Promise<{ deleted: boolean }> {
  return requestJson(`/api/ai/settings/${provider}`, token, 'DELETE');
}

export function askAiAssistant(
  token: string,
  request: {
    provider: AiProviderId;
    task: AiTaskId;
    messages: AiChatMessage[];
    context: Record<string, unknown>;
  }
): Promise<{ content: string }> {
  return requestJson('/api/ai/chat', token, 'POST', request);
}
