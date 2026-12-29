import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Copy, ImagePlus, KeyRound, LogOut, Send, Settings2, ShieldAlert, Trash2, Undo2, X } from 'lucide-react';
import { getEffectiveCatalog } from '../utils/assetCatalog';
import { AiScenarioPreview, stripAiJsonBlocks } from './AiScenarioPreview';
import {
  AiScenarioPlan,
  AiSheetPatch,
  extractScenarioPlan,
  extractSheetPlan,
} from '../utils/aiScenario';
import { Role, RoomState } from '../types/vtt';
import { canUserViewSheet } from '../utils/sheetTemplates';
import {
  AiAccount,
  AiChatMessage,
  AiProviderId,
  AiProviderSettings,
  AiTaskId,
  OllamaStatus,
  askAiAssistant,
  deleteAiProviderSettings,
  getAiProviderSettings,
  getOllamaStatus,
  loginAiAccount,
  registerAiAccount,
  saveAiProviderSettings,
} from '../services/aiAssistant';

interface AIAssistantDialogProps {
  roomState: RoomState | null;
  role: Role;
  userName: string;
  onClose: () => void;
  onApplyScenario?: (plan: AiScenarioPlan, mode?: 'replace' | 'new') => void;
  onApplySheet?: (
    patch: AiSheetPatch
  ) => { ok: true; name: string } | { ok: false; error: string };
  canUndo?: boolean;
  onUndo?: () => void;
}

const SESSION_TOKEN_KEY = 'rpg-ai-session-token';

const PROVIDERS: {
  id: AiProviderId;
  label: string;
  defaultModel: string;
  defaultBaseUrl?: string;
}[] = [
  {
    id: 'ollama',
    label: 'Ollama Local (grátis / ilimitado)',
    defaultModel: 'qwen2.5:3b',
  },
  {
    id: 'groq',
    label: 'Groq (rápido / grátis)',
    defaultModel: 'llama-3.1-8b-instant',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
  },
  { id: 'gemini', label: 'Google Gemini (Visão / Mapas)', defaultModel: 'gemini-2.5-flash' },
  {
    id: 'kafox',
    label: 'Kafox',
    defaultModel: 'kafox-free',
    defaultBaseUrl: 'https://api.kafox.dev/v1',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
  },
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic Claude', defaultModel: 'claude-3-5-haiku-latest' },
  { id: 'openai-compatible', label: 'Outro compatível com OpenAI', defaultModel: '' },
];

const FREE_PRESETS: {
  providerId: AiProviderId;
  label: string;
  baseUrl?: string;
  model: string;
  url: string;
}[] = [
  {
    providerId: 'groq',
    label: 'Groq — NPCs (grátis)',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.1-8b-instant',
    url: 'https://console.groq.com/keys',
  },
  {
    providerId: 'gemini',
    label: 'Google Gemini — Visão / Mapas (grátis)',
    model: 'gemini-2.5-flash',
    url: 'https://aistudio.google.com/apikey',
  },
];

const TASKS: { id: AiTaskId; label: string; hint: string; gmOnly?: boolean }[] = [
  {
    id: 'scenario',
    label: 'Criar / Editar mapa',
    hint: 'Descreva o cenário, envie uma imagem ou peça ajustes no mapa atual.',
    gmOnly: true,
  },
  {
    id: 'character-sheet',
    label: 'Criar / Editar ficha',
    hint: 'Peça para montar ou atualizar ataques, atributos e habilidades da ficha.',
  },
  {
    id: 'session',
    label: 'Planejar sessão',
    hint: 'Peça uma aventura, cenas, desafios ou ganchos para a próxima sessão.',
    gmOnly: true,
  },
];

function buildRoomContext(
  roomState: RoomState | null,
  role: Role,
  userName: string,
  requestText: string,
  task: AiTaskId
): Record<string, unknown> {
  if (!roomState) return {};

  const allTiles = Object.values(roomState.tiles || {});
  const terrainCounts: Record<string, number> = {};
  const propCounts: Record<string, number> = {};
  for (const tile of allTiles) {
    terrainCounts[tile.terrain] = (terrainCounts[tile.terrain] || 0) + 1;
    if (tile.prop !== 'none') propCounts[tile.prop] = (propCounts[tile.prop] || 0) + 1;
  }

  const miniatures = Object.values(roomState.miniatures || {})
    .filter((mini) => role === 'gm' || !mini.sheet?.hiddenFromPlayers)
    .slice(0, 60)
    .map((mini) => ({
      id: mini.id,
      name: mini.name,
      description: mini.aiDescription || undefined,
      ownerName: mini.ownerName || undefined,
      type: mini.isPropOnly ? 'scenery' : mini.sheet?.isMonster ? 'monster' : 'character',
      collision: mini.collision ? true : undefined,
      x: mini.x,
      z: mini.z,
      footprint: mini.footprint,
      hp: mini.hp,
      maxHp: mini.maxHp,
      sheet:
        mini.sheet && canUserViewSheet(mini, role)
          ? {
              raceOrType: mini.sheet.raceOrType,
              classOrRole: mini.sheet.classOrRole,
              levelOrCr: mini.sheet.levelOrCr,
              ac: mini.sheet.ac,
              speed: mini.sheet.speed,
              stats: mini.sheet.stats,
              attacks: mini.sheet.attacks,
              abilities: mini.sheet.abilities,
              equipment: mini.sheet.equipment,
            }
          : undefined,
    }));

  const annotations = Object.values(roomState.annotations || {})
    .filter((annotation) => role === 'gm' || !annotation.gmOnly)
    .slice(0, 80)
    .map((annotation) => ({
      kind: annotation.kind,
      x: annotation.x,
      z: annotation.z,
      radius: annotation.radius,
      label: annotation.label,
    }));

  const letters: Record<string, string> = {
    void: '.', stone: 's', grass: 'g', wood: 'w', cobble: 'c', water: '~', lava: 'L', snow: 'N', sand: 'a',
  };
  const terrainGrid: string[] = [];
  const elevationGrid: string[] = [];
  for (let z = 0; z < roomState.rows; z += 1) {
    let tRow = '';
    let eRow = '';
    for (let x = 0; x < roomState.cols; x += 1) {
      const tile = roomState.tiles?.[`${x},${z}`];
      tRow += tile ? letters[tile.terrain] || '?' : '.';
      eRow += tile && tile.terrain !== 'void' ? String(tile.elevation) : '0';
    }
    terrainGrid.push(tRow);
    elevationGrid.push(eRow);
  }
  const tileProps = allTiles
    .filter((tile) => tile.prop !== 'none')
    .slice(0, 250)
    .map((tile) => [tile.x, tile.z, tile.prop, tile.propRotation]);
  const collisionBlocks = allTiles
    .filter((tile) => tile.collision === true)
    .slice(0, 300)
    .map((tile) => [tile.x, tile.z]);
  const sceneObjects = Object.values(roomState.miniatures || {})
    .filter((mini) => mini.isPropOnly)
    .slice(0, 120)
    .map((mini) => ({
      name: mini.name,
      description: mini.aiDescription || undefined,
      asset: (mini.assetId || '').replace(/^cat:/, '') || mini.name,
      x: mini.x,
      z: mini.z,
      size: mini.footprint,
      collision: mini.collision ? true : undefined,
    }));

  const normalizeSearch = (value: string) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const ignoredWords = new Set([
    'para', 'com', 'uma', 'umas', 'uns', 'por', 'favor', 'fazer', 'criar', 'colocar',
    'mapa', 'cenario', 'tabuleiro', 'quero', 'varias', 'varios', 'mais', 'pode',
  ]);
  const requestTokens = normalizeSearch(requestText)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !ignoredWords.has(token));
  const categoryHints: Record<string, string[]> = {
    home: ['casa', 'casas', 'cabana', 'vila', 'cidade', 'castelo', 'construcao', 'predio'],
    tavern: ['taverna', 'pousada', 'mesa', 'barril', 'interior', 'quarto', 'mercador'],
    dungeon: ['masmorra', 'ruina', 'parede', 'muro', 'portal', 'torre', 'ponte', 'templo'],
    nature: ['floresta', 'arvore', 'pedra', 'rocha', 'natureza', 'montanha', 'campo'],
    character: ['heroi', 'personagem', 'jogador', 'npc', 'aliado'],
    monster: ['monstro', 'inimigo', 'chefe', 'dragao', 'morto', 'demonio'],
  };
  const normalizedRequest = normalizeSearch(requestText);
  const fullCatalog = getEffectiveCatalog();
  const scoreItem = (item: (typeof fullCatalog)[number]) => {
    const searchable = normalizeSearch(
      `${item.id} ${item.title} ${item.description} ${item.category}`
    );
    let score = requestTokens.reduce(
      (total, token) => total + (searchable.includes(token) ? 12 : 0),
      0
    );
    if (categoryHints[item.category]?.some((hint) => normalizedRequest.includes(hint))) {
      score += 30;
    }
    return score;
  };
  const compactCatalogEntry = (item: (typeof fullCatalog)[number]) => ({
    id: item.id,
    title: item.title,
    cat: item.category,
    size: item.footprint,
    col: item.collision ? `${item.collisionWidth}x${item.collisionDepth}` : false,
    desc: item.description.slice(0, 95),
  });
  // Sempre inclui TODOS os modelos de cenário (home, nature, tavern, dungeon) para a IA nunca perder casas, árvores ou móveis,
  // mais os melhores personagens (NPCs/heróis) e monstros relevantes ao pedido.
  const sceneryItems = fullCatalog
    .filter((item) => item.isPropOnly)
    .sort((a, b) => {
      if (a.category === 'home' && b.category !== 'home') return -1;
      if (b.category === 'home' && a.category !== 'home') return 1;
      return scoreItem(b) - scoreItem(a);
    });
  const actorLimit = task === 'character-sheet' ? 56 : 30;
  const actorItems = fullCatalog
    .filter((item) => !item.isPropOnly)
    .sort((a, b) => scoreItem(b) - scoreItem(a))
    .slice(0, actorLimit);
  const objectCatalog = [...sceneryItems, ...actorItems].map(compactCatalogEntry);

  const context: Record<string, any> = {
    boardSummary: `Tabuleiro atual: ${roomState.cols} colunas (x de 0 a ${roomState.cols - 1}) x ${roomState.rows} linhas (z de 0 a ${roomState.rows - 1}), ambiente atual: ${roomState.environment || 'starry'}. Ao criar cenário novo, preencha 100% do chão (0..${roomState.cols - 1}, 0..${roomState.rows - 1}) e use SOMENTE objetos do objectCatalog.`,
    board: {
      cols: roomState.cols,
      rows: roomState.rows,
      maxX: roomState.cols - 1,
      maxZ: roomState.rows - 1,
      environment: roomState.environment || 'starry',
      presetName: roomState.presetName,
    },
    sceneName: roomState.activeSceneId
      ? roomState.scenes?.[roomState.activeSceneId]?.name
      : undefined,
    existingScenes: Object.values(roomState.scenes || {})
      .slice(0, 30)
      .map((scene) => scene.name),
    terrainLegend: '. vazio, s pedra, g grama, w madeira, c calçamento/estrada, ~ água, L lava, N neve, a areia; linhas = z, colunas = x',
    terrainGrid,
    elevationGrid,
    collisionBlocks,
    sceneObjects,
    objectCatalogInfo: `Catálogo homologado completo de cenário (${sceneryItems.length} modelos: casas, natureza, taverna, masmorra) + ${actorItems.length} personagens/monstros. Use SOMENTE estes IDs no campo "objects".`,
    objectCatalog,
    roomId: roomState.roomId,
    portals: annotations.filter((annotation) => annotation.kind === 'portal'),
    terrainCounts,
    miniatures,
    annotations,
    requestingUser: role === 'gm' ? 'Mestre' : userName,
  };

  // O backend aceita até 90 mil caracteres. Se o mapa for enorme (ex.: 64x64), compactamos apenas dados secundários preservando o catálogo de cenário.
  if (JSON.stringify(context).length > 76000) {
    context.sceneObjects = context.sceneObjects.slice(0, 60);
    context.miniatures = context.miniatures.slice(0, 30);
    context.annotations = context.annotations.slice(0, 40);
    context.collisionBlocks = context.collisionBlocks.slice(0, 180);
  }
  if (JSON.stringify(context).length > 84000) {
    context.objectCatalog = context.objectCatalog.map((item: any) => ({
      id: item.id,
      title: item.title,
      cat: item.cat,
      size: item.size,
      col: item.col,
    }));
    context.miniatures = context.miniatures.map((mini: any) => ({
      id: mini.id,
      name: mini.name,
      type: mini.type,
      x: mini.x,
      z: mini.z,
      footprint: mini.footprint,
    }));
  }
  if (JSON.stringify(context).length > 38000) {
    context.sceneObjects = context.sceneObjects.slice(0, 30).map((item: any) => ({
      asset: item.asset,
      x: item.x,
      z: item.z,
      size: item.size,
    }));
    context.annotations = context.annotations.slice(0, 20).map((item: any) => ({
      kind: item.kind,
      x: item.x,
      z: item.z,
      radius: item.radius,
      label: String(item.label || '').slice(0, 60),
    }));
    context.portals = context.portals.slice(0, 15).map((item: any) => ({
      kind: item.kind,
      x: item.x,
      z: item.z,
      radius: item.radius,
      label: String(item.label || '').slice(0, 60),
    }));
  }
  if (JSON.stringify(context).length > 39000) {
    context.terrainGrid = [];
    context.elevationGrid = [];
    context.gridNotice = 'Grades omitidas por tamanho; use board.cols, board.rows e os resumos.';
  }
  return context;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.';
}

export const AIAssistantDialog: React.FC<AIAssistantDialogProps> = ({
  roomState,
  role,
  userName,
  onClose,
  onApplyScenario,
  onApplySheet,
  canUndo = false,
  onUndo,
}) => {
  const [token, setToken] = useState(() =>
    typeof window === 'undefined'
      ? ''
      : window.localStorage.getItem(SESSION_TOKEN_KEY) ||
        window.sessionStorage.getItem(SESSION_TOKEN_KEY) ||
        ''
  );
  const [account, setAccount] = useState<AiAccount | null>(null);
  // Avisa a mesa (App.tsx) que a conta mudou: o servidor passa a usar o
  // provedor de IA desta conta nas falas dos NPCs.
  useEffect(() => {
    window.dispatchEvent(new Event('rpg-ai-auth-changed'));
  }, [token]);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [settings, setSettings] = useState<AiProviderSettings[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus | null>(null);
  const [provider, setProvider] = useState<AiProviderId>('ollama');
  const [editProvider, setEditProvider] = useState<AiProviderId>('ollama');
  const [model, setModel] = useState('qwen2.5:3b');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const availableTasks = useMemo(
    () => TASKS.filter((item) => role === 'gm' || !item.gmOnly),
    [role]
  );
  const [task, setTask] = useState<AiTaskId>(() =>
    role === 'player' ? 'character-sheet' : 'scenario'
  );
  const chatStorageKey = `rpg-ai-chat:${roomState?.roomId || 'default'}:${roomState?.activeSceneId || 'main'}`;
  const [messages, setMessages] = useState<AiChatMessage[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(chatStorageKey);
      const parsed = raw ? (JSON.parse(raw) as AiChatMessage[]) : [];
      return Array.isArray(parsed) ? parsed.slice(-30) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(chatStorageKey);
      const parsed = raw ? (JSON.parse(raw) as AiChatMessage[]) : [];
      setMessages(Array.isArray(parsed) ? parsed.slice(-30) : []);
    } catch {
      setMessages([]);
    }
  }, [chatStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const compact = messages.slice(-30).map(({ role: r, content }) => ({ role: r, content }));
      window.localStorage.setItem(chatStorageKey, JSON.stringify(compact));
    } catch {
      /* ignora se localStorage estiver cheio */
    }
  }, [chatStorageKey, messages]);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<string | null>(null);
  const messageListRef = useRef<HTMLDivElement | null>(null);

  const configuredProviders = useMemo(
    () => new Set(settings.map((setting) => setting.provider)),
    [settings]
  );
  const selectedProviderSettings = settings.find((setting) => setting.provider === editProvider);
  const currentTask = availableTasks.find((item) => item.id === task) || availableTasks[0];

  useEffect(() => {
    if (!availableTasks.some((item) => item.id === task)) {
      setTask(availableTasks[0].id);
    }
  }, [availableTasks, task]);

  useEffect(() => {
    const element = messageListRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoadingSettings(true);
    getAiProviderSettings(token)
      .then((loaded) => {
        if (!active) return;
        setSettings(loaded);
        if (loaded.length === 0) setSettingsOpen(true);
        else if (!loaded.some((item) => item.provider === provider)) {
          setProvider(loaded[0].provider);
          setEditProvider(loaded[0].provider);
        }
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        if (getErrorMessage(loadError).includes('sessão expirou')) {
          window.localStorage.removeItem(SESSION_TOKEN_KEY);
          window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
          setToken('');
          setSettings([]);
        }
        setError(getErrorMessage(loadError));
      })
      .finally(() => {
        if (active) setLoadingSettings(false);
      });
    getOllamaStatus(token)
      .then((status) => {
        if (active) setOllamaStatus(status);
      })
      .catch(() => {
        if (active) setOllamaStatus(null);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    const info = PROVIDERS.find((item) => item.id === editProvider);
    const fallbackModel =
      editProvider === 'ollama' && ollamaStatus?.activeModel
        ? ollamaStatus.activeModel
        : info?.defaultModel || '';
    setModel(selectedProviderSettings?.model || fallbackModel);
    setBaseUrl(selectedProviderSettings?.baseUrl || info?.defaultBaseUrl || '');
    setApiKey('');
  }, [editProvider, selectedProviderSettings?.model, selectedProviderSettings?.baseUrl, ollamaStatus?.activeModel]);

  const submitAccount = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const result =
        authMode === 'register'
          ? await registerAiAccount(name.trim(), email.trim(), password)
          : await loginAiAccount(email.trim(), password);
      window.localStorage.setItem(SESSION_TOKEN_KEY, result.token);
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, result.token);
      setToken(result.token);
      setAccount(result.user);
      setPassword('');
      setNotice('Conta conectada. Configure uma chave de IA para começar.');
      setSettingsOpen(true);
    } catch (authError: unknown) {
      setError(getErrorMessage(authError));
    } finally {
      setLoading(false);
    }
  };

  const signOut = () => {
    window.localStorage.removeItem(SESSION_TOKEN_KEY);
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    setToken('');
    setAccount(null);
    setSettings([]);
    setMessages([]);
    setApiKey('');
    setNotice(null);
    setError(null);
  };

  const saveProvider = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const needsUrl =
        editProvider === 'openai-compatible' ||
        editProvider === 'kafox' ||
        editProvider === 'groq' ||
        editProvider === 'openrouter';
      const saved = await saveAiProviderSettings(token, {
        provider: editProvider,
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(needsUrl && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
      });
      setSettings((current) => [
        ...current.filter((setting) => setting.provider !== saved.provider),
        saved,
      ]);
      setProvider(saved.provider);
      setApiKey('');
      setNotice(`${PROVIDERS.find((item) => item.id === editProvider)?.label || editProvider} configurado e selecionado.`);
    } catch (saveError: unknown) {
      setError(getErrorMessage(saveError));
    } finally {
      setLoading(false);
    }
  };

  const removeProvider = async () => {
    if (!token || !selectedProviderSettings) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await deleteAiProviderSettings(token, editProvider);
      setSettings((current) => {
        const remaining = current.filter((setting) => setting.provider !== editProvider);
        if (provider === editProvider && remaining.length > 0) {
          setProvider(remaining[0].provider);
        }
        return remaining;
      });
      setApiKey('');
      setNotice('Configuração removida do servidor.');
    } catch (removeError: unknown) {
      setError(getErrorMessage(removeError));
    } finally {
      setLoading(false);
    }
  };

  const compressImageFile = async (file: File): Promise<string> => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Imagem inválida ou não suportada.'));
      el.src = dataUrl;
    });
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.84);
  };

  const handleAttachImageFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Envie uma imagem (.PNG, .JPG ou .WEBP).');
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      setAttachedImage(compressed);
      setError(null);
    } catch (imgErr: unknown) {
      setError(getErrorMessage(imgErr));
    }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    const prompt = input.trim() || (attachedImage ? 'Use esta imagem como referência para montar/modificar o mapa.' : '');
    if (!token || !prompt || loading) return;
    if (!configuredProviders.has(provider)) {
      setError('Configure a chave do provedor selecionado antes de enviar mensagens.');
      setSettingsOpen(true);
      return;
    }

    const currentImage = attachedImage;
    const userMessage: AiChatMessage = {
      role: 'user',
      content: prompt,
      ...(currentImage ? { imageDataUrl: currentImage } : {}),
    };
    const nextMessages: AiChatMessage[] = [...messages, userMessage].slice(-12);
    setMessages(nextMessages);
    setInput('');
    setAttachedImage(null);
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const normalizedPrompt = prompt
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const requestTask: AiTaskId =
        role === 'gm' && /\b(mapa|cenario|tabuleiro|terreno|construir|preencher)\b/.test(normalizedPrompt)
          ? 'scenario'
          : task;
      if (requestTask !== task) setTask(requestTask);
      const payloadMessages = nextMessages.map((msg, idx) =>
        idx === nextMessages.length - 1 ? msg : { role: msg.role, content: msg.content }
      );
      const result = await askAiAssistant(token, {
        provider,
        task: requestTask,
        messages: payloadMessages,
        context: buildRoomContext(roomState, role, userName, prompt, requestTask),
      });
      const assistantMessage: AiChatMessage = { role: 'assistant', content: result.content };
      setMessages((current) => [...current, assistantMessage].slice(-30));
    } catch (chatError: unknown) {
      setMessages(messages);
      setInput(prompt);
      if (currentImage) setAttachedImage(currentImage);
      setError(getErrorMessage(chatError));
    } finally {
      setLoading(false);
    }
  };

  const copyMessage = async (messageId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopyState(messageId);
      window.setTimeout(() => setCopyState(null), 1500);
    } catch {
      setError('Não foi possível copiar. Selecione e copie o texto manualmente.');
    }
  };

  const configuredProviderLabel =
    PROVIDERS.find((item) => item.id === provider)?.label || provider;

  return (
    <div className="pointer-events-none fixed bottom-2 right-2 top-14 sm:bottom-3 sm:right-3 sm:top-16 z-[80] flex w-[min(420px,calc(100vw-1rem))] sm:w-[min(420px,calc(100vw-1.5rem))] items-stretch">
      <section
        role="dialog"
        aria-labelledby="ai-assistant-title"
        className="dw-modal pointer-events-auto flex w-full flex-col overflow-hidden text-stone-100"
      >
        <header className="dw-modal-header shrink-0 flex items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded border border-[#d9be83]/40 bg-[#d9be83]/12 text-[#f4dfac]">
              <Bot className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="ai-assistant-title" className="font-display text-sm font-bold uppercase tracking-[0.09em] text-[#f6e6be] truncate">
                Assistente IA
              </h2>
              <p className="text-[11px] text-[#b8ad97] truncate">
                Sessões, cenários e fichas
                {roomState ? ` · Mapa ${roomState.cols}×${roomState.rows}` : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  window.localStorage.removeItem(chatStorageKey);
                  setNotice('Conversa limpa.');
                }}
                title="Limpar histórico desta conversa"
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-rose-300 cursor-pointer"
                aria-label="Limpar conversa"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            {canUndo && onUndo && (
              <button
                type="button"
                onClick={() => {
                  onUndo();
                  setNotice('Última alteração desfeita.');
                }}
                title="Desfazer última alteração aplicada (Ctrl+Z)"
                className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-950/30 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-900/50 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Desfazer</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white"
              aria-label="Fechar assistente de IA"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {!token ? (
          <form onSubmit={submitAccount} className="space-y-3 overflow-y-auto p-4">
            <p className="text-xs leading-relaxed text-stone-300">
              Crie ou entre na sua conta do RPG Ação para guardar suas chaves de IA criptografadas
              no servidor. A chave não é armazenada no navegador.
            </p>
            {authMode === 'register' && (
              <label className="block text-xs text-stone-300">
                Nome
                <input
                  required
                  maxLength={100}
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-3 py-2 text-sm text-white"
                />
              </label>
            )}
            <label className="block text-xs text-stone-300">
              E-mail
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="block text-xs text-stone-300">
              Senha
              <input
                required
                type="password"
                minLength={6}
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-3 py-2 text-sm text-white"
              />
            </label>
            {error && <p className="text-xs text-rose-300">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setAuthMode(authMode === 'login' ? 'register' : 'login');
                  setError(null);
                }}
                className="text-xs text-sky-300 hover:text-sky-200"
              >
                {authMode === 'login' ? 'Criar uma conta' : 'Já tenho uma conta'}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {loading ? 'Aguarde...' : authMode === 'login' ? 'Entrar' : 'Criar conta'}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 px-4 py-2">
              <span className="text-xs text-stone-400">
                Conta: <strong className="text-stone-200">{account?.email || 'conectada'}</strong>
              </span>
              <button
                type="button"
                onClick={signOut}
                className="flex items-center gap-1 text-[11px] text-stone-400 hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sair
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="border-b border-stone-800 p-3">
                <button
                  type="button"
                  onClick={() => setSettingsOpen((open) => !open)}
                  className="flex w-full items-center justify-between rounded-lg px-1 py-1 text-left text-xs font-semibold text-amber-200"
                  aria-expanded={settingsOpen}
                >
                  <span className="flex items-center gap-2">
                    <Settings2 className="h-4 w-4" />
                    Provedores e chaves
                    {settings.length > 0 && (
                      <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-[10px] text-emerald-300">
                        {settings.length} configurado(s)
                      </span>
                    )}
                  </span>
                  <span>{settingsOpen ? '−' : '+'}</span>
                </button>

                {settingsOpen && (
                  <form onSubmit={saveProvider} className="mt-3 flex flex-col gap-2.5">
                    {settings.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-stone-400">Salvos:</span>
                        {settings.map((s) => {
                          const label =
                            PROVIDERS.find((item) => item.id === s.provider)?.label || s.provider;
                          return (
                            <button
                              key={s.provider}
                              type="button"
                              onClick={() => setEditProvider(s.provider)}
                              className={`rounded-full border px-2 py-0.5 cursor-pointer ${
                                editProvider === s.provider
                                  ? 'border-amber-400 bg-amber-950/50 text-amber-200 font-semibold'
                                  : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-950/60'
                              }`}
                            >
                              ✓ {label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <label className="block text-xs text-stone-300">
                      Provedor para configurar / adicionar
                      <select
                        value={editProvider}
                        onChange={(event) => setEditProvider(event.target.value as AiProviderId)}
                        className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-2.5 py-2 text-sm text-white"
                      >
                        {PROVIDERS.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                            {configuredProviders.has(item.id) ? ' (configurado)' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs text-stone-300">
                      Modelo (ID da API)
                      <input
                        required
                        maxLength={120}
                        list={`ai-models-${editProvider}`}
                        value={model}
                        onChange={(event) => setModel(event.target.value)}
                        placeholder="Ex.: kafox-free ou gemini-2.5-flash"
                        className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-3 py-2 text-sm text-white"
                      />
                      <datalist id={`ai-models-${editProvider}`}>
                        {editProvider === 'ollama' && (
                          <>
                            {Array.from(
                              new Set([
                                ...(ollamaStatus?.models || []),
                                'qwen2.5:3b',
                                'qwen2.5:1.5b',
                                'gemma3:4b',
                                'llama3.2:3b',
                              ])
                            ).map((name) => (
                              <option key={name} value={name} />
                            ))}
                          </>
                        )}
                        {editProvider === 'gemini' && (
                          <>
                            <option value="gemini-2.5-flash" />
                            <option value="gemini-2.5-flash-lite" />
                            <option value="gemini-2.5-pro" />
                          </>
                        )}
                        {editProvider === 'kafox' && (
                          <>
                            <option value="kafox-free" />
                            <option value="glm-5.3-flash" />
                            <option value="glm-4.5-flash" />
                            <option value="deepseek-freemium" />
                            <option value="openai/gpt-oss-120b" />
                            <option value="nvidia/nemotron-3.5-lightning:free" />
                          </>
                        )}
                        {editProvider === 'groq' && (
                          <>
                            <option value="llama-3.1-8b-instant" />
                            <option value="llama-3.3-70b-versatile" />
                          </>
                        )}
                        {editProvider === 'openrouter' && (
                          <>
                            <option value="meta-llama/llama-3.3-70b-instruct:free" />
                            <option value="google/gemma-3-27b-it:free" />
                          </>
                        )}
                        {editProvider === 'openai' && (
                          <>
                            <option value="gpt-4o-mini" />
                            <option value="gpt-4o" />
                          </>
                        )}
                        {editProvider === 'anthropic' && (
                          <>
                            <option value="claude-3-5-haiku-latest" />
                            <option value="claude-3-5-sonnet-latest" />
                          </>
                        )}
                        {editProvider === 'openai-compatible' && (
                          <>
                            <option value="llama-3.3-70b-versatile" />
                            <option value="meta-llama/llama-3.3-70b-instruct:free" />
                          </>
                        )}
                      </datalist>
                    </label>
                    {(editProvider === 'openai-compatible' || editProvider === 'kafox') && (
                      <label className="block text-xs text-stone-300">
                        URL HTTPS base do provedor
                        <input
                          required
                          type="url"
                          maxLength={500}
                          value={baseUrl}
                          onChange={(event) => setBaseUrl(event.target.value)}
                          placeholder={
                            editProvider === 'kafox'
                              ? 'https://api.kafox.dev/v1'
                              : 'https://seu-provedor.example/v1'
                          }
                          className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-3 py-2 text-sm text-white"
                        />
                      </label>
                    )}
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-400">
                      <span>Padrões grátis:</span>
                      {FREE_PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setEditProvider(preset.providerId);
                            window.setTimeout(() => {
                              setModel(preset.model);
                              setBaseUrl(preset.baseUrl || '');
                            }, 0);
                          }}
                          className="rounded-full border border-emerald-500/40 px-2.5 py-1 text-emerald-300 hover:bg-emerald-950/40 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                      {FREE_PRESETS.filter((preset) => preset.providerId === editProvider).map((preset) => (
                        <a
                          key={preset.url}
                          href={preset.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-300 underline"
                        >
                          Obter chave
                        </a>
                      ))}
                    </div>
                    <p className="text-[10px] leading-relaxed text-sky-300/80">
                      Uso automático: <strong>Ollama Local (grátis e ilimitado)</strong> é priorizado nas falas dos NPCs quando online; <strong>Groq</strong> e os demais provedores entram como reserva; <strong>Google Gemini</strong> é priorizado no Mapear Rig (4 Fotos).
                    </p>
                    {editProvider === 'ollama' ? (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 text-[11px] text-emerald-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            {ollamaStatus?.online
                              ? '● Ollama local online (sem chave de API)'
                              : '○ Ollama local offline'}
                          </span>
                          {ollamaStatus?.hasEmbedModel && (
                            <span className="rounded bg-emerald-900/60 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              RAG ativo
                            </span>
                          )}
                        </div>
                        {ollamaStatus?.models && ollamaStatus.models.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-stone-400">Instalados:</span>
                            {ollamaStatus.models.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setModel(m)}
                                className={`rounded-full border px-2 py-0.5 text-[10px] cursor-pointer ${
                                  model === m
                                    ? 'border-amber-400 bg-amber-950/50 text-amber-200 font-semibold'
                                    : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/50'
                                }`}
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        <label className="block text-xs text-stone-300">
                          Chave da API
                          <input
                            type="password"
                            autoComplete="new-password"
                            required={!selectedProviderSettings}
                            value={apiKey}
                            onChange={(event) => setApiKey(event.target.value)}
                            placeholder={
                              selectedProviderSettings
                                ? 'Configurada; deixe vazio para manter ou informe uma nova'
                                : 'Cole a chave de API do provedor'
                            }
                            className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-3 py-2 text-sm text-white"
                          />
                        </label>
                        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-stone-500">
                          <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          Chaves são criptografadas no backend. Use o app em HTTPS; nunca compartilhe
                          sua chave no chat.
                        </p>
                      </>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={loading || loadingSettings || !model.trim()}
                        className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {loading ? 'Salvando...' : 'Salvar configuração'}
                      </button>
                      {selectedProviderSettings && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={removeProvider}
                          className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs text-rose-300 hover:bg-rose-950/40 disabled:opacity-50"
                        >
                          Remover provedor
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </div>

              <div className="flex min-h-0 flex-1 flex-col p-3">
                <div className="mb-2 flex flex-wrap items-end gap-2">
                  <label className="min-w-[140px] flex-1 text-xs text-stone-300">
                    Tipo de ajuda
                    <select
                      value={task}
                      onChange={(event) => {
                        setTask(event.target.value as AiTaskId);
                        setMessages([]);
                      }}
                      className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-2.5 py-2 text-sm text-white"
                    >
                      {availableTasks.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="min-w-[140px] flex-1 text-xs text-stone-300">
                    Provedor ativo
                    <select
                      value={provider}
                      onChange={(event) => setProvider(event.target.value as AiProviderId)}
                      className="mt-1 w-full rounded-lg border border-stone-700 bg-[#090c11] px-2.5 py-2 text-sm text-white"
                    >
                      {PROVIDERS.map((item) => (
                        <option
                          key={item.id}
                          value={item.id}
                          disabled={!configuredProviders.has(item.id)}
                        >
                          {item.label}
                          {configuredProviders.has(item.id) ? '' : ' (configure acima)'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="w-full text-[11px] text-stone-500">{currentTask.hint}</p>
                </div>

                <div
                  ref={messageListRef}
                  role="log"
                  aria-label="Conversa com o assistente de RPG"
                  className="min-h-36 flex-1 space-y-2 overflow-y-auto overflow-x-hidden rounded-xl border border-stone-800 bg-[#090c11] p-2.5 sm:p-3"
                >
                  {messages.length === 0 ? (
                    <div className="flex h-full min-h-28 flex-col items-center justify-center gap-2 text-center text-xs text-stone-500">
                      <Bot className="h-7 w-7 text-stone-600" />
                      <p>
                        {configuredProviders.has(provider)
                          ? 'Faça uma pergunta para começar.'
                          : 'Configure um provedor para iniciar a conversa.'}
                      </p>
                    </div>
                  ) : (
                    messages.map((message, index) => (
                      <article
                        key={`${index}-${message.role}`}
                        className={`rounded-xl border p-2.5 min-w-0 ${
                          message.role === 'user'
                            ? 'ml-4 sm:ml-8 border-sky-500/20 bg-sky-950/20'
                            : 'mr-2 sm:mr-4 border-stone-700 bg-[#151a23]'
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                            {message.role === 'user' ? 'Você' : configuredProviderLabel}
                          </span>
                          {message.role === 'assistant' && (
                            <button
                              type="button"
                              onClick={() => copyMessage(`${index}`, message.content)}
                              title="Copiar resposta"
                              className="flex items-center gap-1 text-[10px] text-stone-500 hover:text-amber-300"
                            >
                              <Copy className="h-3 w-3" />
                              {copyState === `${index}` ? 'Copiado' : 'Copiar'}
                            </button>
                          )}
                        </div>
                        {message.imageDataUrl && (
                          <img
                            src={message.imageDataUrl}
                            alt="Imagem de referência enviada"
                            className="mb-2 max-h-36 rounded-lg border border-stone-700 object-contain"
                          />
                        )}
                        {message.role === 'assistant' && onApplySheet && (() => {
                          const sheetPlan = extractSheetPlan(message.content);
                          if (!sheetPlan) return null;
                          const labelName = sheetPlan.targetName || sheetPlan.name;
                          return (
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const res = onApplySheet(sheetPlan);
                                  if ('name' in res) {
                                    setError(null);
                                    setNotice(`Ficha de "${res.name}" atualizada com sucesso!`);
                                  } else {
                                    setError(res.error);
                                  }
                                }}
                                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 cursor-pointer"
                              >
                                ✨ Aplicar na ficha{labelName ? `: ${labelName}` : ''}
                              </button>
                            </div>
                          );
                        })()}
                        {message.role === 'assistant' && (() => {
                          const plan = extractScenarioPlan(message.content);
                          if (!plan) return null;
                          if (role !== 'gm' || !onApplyScenario) {
                            return (
                              <p className="mt-2 text-[11px] text-amber-300/80">
                                Somente o Mestre pode aplicar alterações no mapa.
                              </p>
                            );
                          }
                          const isPartialEdit = plan.clear === false;
                          return (
                            <div className="space-y-2">
                              <AiScenarioPreview plan={plan} roomState={roomState} />
                              <div className="flex flex-wrap gap-2">
                              {isPartialEdit ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onApplyScenario(plan, 'replace');
                                      setNotice(`Alterações "${plan.name || 'IA'}" aplicadas ao mapa atual.`);
                                    }}
                                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                                  >
                                    ✨ Aplicar alterações no mapa
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onApplyScenario(plan, 'new');
                                      setNotice(`Novo cenário "${plan.name || 'IA'}" criado e aberto.`);
                                    }}
                                    className="rounded-lg border border-stone-600 px-3 py-1.5 text-xs font-semibold text-stone-200 hover:bg-stone-800"
                                  >
                                    Criar como novo cenário
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onApplyScenario(plan, 'new');
                                      setNotice(`Novo cenário "${plan.name || 'IA'}" criado e aberto.`);
                                    }}
                                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                                  >
                                    ✨ Criar como novo cenário
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (
                                        !window.confirm(
                                          'Isso substitui o mapa atual (dá para desfazer com Ctrl+Z). Continuar?'
                                        )
                                      ) {
                                        return;
                                      }
                                      onApplyScenario(plan, 'replace');
                                      setNotice(`Cenário "${plan.name || 'IA'}" aplicado ao mapa atual.`);
                                    }}
                                    className="rounded-lg border border-amber-500/60 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-950/40"
                                  >
                                    Substituir mapa atual
                                  </button>
                                </>
                              )}
                              </div>
                            </div>
                          );
                        })()}
                        {(() => {
                          const displayText =
                            message.role === 'assistant'
                              ? stripAiJsonBlocks(message.content)
                              : message.content;
                          if (!displayText) return null;
                          return (
                            <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-stone-200">
                              {displayText}
                            </p>
                          );
                        })()}
                      </article>
                    ))
                  )}
                  {loading && token && (
                    <p className="px-2 py-1 text-xs text-amber-200" aria-live="polite">
                      A IA está preparando uma resposta...
                    </p>
                  )}
                </div>

                <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed text-amber-200/70">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Ao gerar, o resumo do mapa atual, objetos visíveis e fichas permitidas para seu
                  papel será enviado ao provedor selecionado.
                </p>
                {attachedImage && (
                  <div className="mt-2 flex items-center gap-2 rounded-xl border border-stone-700 bg-[#090c11] p-1.5">
                    <img
                      src={attachedImage}
                      alt="Prévia da imagem anexada"
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                    <span className="flex-1 text-[11px] text-stone-300">
                      Imagem anexada para a IA analisar
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachedImage(null)}
                      className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
                      aria-label="Remover imagem anexada"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <form onSubmit={sendMessage} className="mt-2 flex items-end gap-2">
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => {
                      void handleAttachImageFile(event.target.files?.[0]);
                      event.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    title="Anexar imagem de referência (planta, mapa ou print) — ou cole com Ctrl+V"
                    className="flex h-11 shrink-0 items-center justify-center rounded-xl border border-stone-700 bg-[#090c11] px-2.5 text-stone-300 hover:border-amber-500/60 hover:text-amber-300 cursor-pointer"
                    aria-label="Anexar imagem"
                  >
                    <ImagePlus className="h-4 w-4" />
                  </button>
                  <textarea
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onPaste={(event) => {
                      const items = event.clipboardData?.items;
                      if (!items) return;
                      for (const item of Array.from(items)) {
                        if (item.type.startsWith('image/')) {
                          event.preventDefault();
                          void handleAttachImageFile(item.getAsFile());
                          break;
                        }
                      }
                    }}
                    maxLength={6000}
                    rows={2}
                    placeholder="Escreva sua ideia ou cole uma imagem (Ctrl+V)..."
                    className="min-h-12 min-w-0 flex-1 resize-y rounded-xl border border-stone-700 bg-[#090c11] px-3 py-2 text-xs text-white placeholder:text-stone-600"
                    aria-label="Mensagem para o assistente de IA"
                  />
                  <button
                    type="submit"
                    disabled={loading || (!input.trim() && !attachedImage) || !configuredProviders.has(provider)}
                    className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Enviar
                  </button>
                </form>
              </div>
            </div>
          </>
        )}

        {(error || notice) && (
          <div
            role={error ? 'alert' : 'status'}
            className={`border-t px-4 py-2 text-xs ${
              error
                ? 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                : 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
            }`}
          >
            {error || notice}
          </div>
        )}
      </section>
    </div>
  );
};
