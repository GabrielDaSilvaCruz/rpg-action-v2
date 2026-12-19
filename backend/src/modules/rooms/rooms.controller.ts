import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  BadRequestException,
  NotFoundException,
  Inject,
  Query,
  Res,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { CreateRoomUseCase } from './use-cases/create-room.use-case';
import { ListRoomsUseCase } from './use-cases/list-rooms.use-case';
import { GetRoomByIdUseCase } from './use-cases/get-room-by-id.use-case';
import { CreateRoomDto } from './dto/create-room.dto';
import { IStorageService, STORAGE_SERVICE_TOKEN } from '../../core/contracts/storage.service.interface';
import {
  GeminiTtsUnavailable,
  geminiTtsStatus,
  getCachedGeminiTts,
  isGeminiTtsConfigured,
  synthesizeGeminiTts,
} from './npc-ai/gemini-tts';
import {
  extractGoogleDriveFileId,
  extractGoogleDriveFolderId,
  googleDriveDownloadUrl,
  listPublicGoogleDriveAssets,
} from './google-drive';

const MAX_REMOTE_ASSET_BYTES = 500 * 1024 * 1024;

function filenameFromContentDisposition(value: string | null): string | null {
  if (!value) return null;
  const utf8 = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].replace(/^['"]|['"]$/g, ''));
    } catch {
      // tenta o filename simples abaixo
    }
  }
  const simple = value.match(/filename="([^"]+)"|filename=([^;]+)/i);
  return (simple?.[1] || simple?.[2] || '').trim() || null;
}

function detectAssetExtension(buffer: Buffer, filename: string, contentType: string): string {
  const named = filename.split('.').pop()?.toLowerCase() || '';
  const supported = ['stl', 'obj', 'glb', 'gltf', 'png', 'jpg', 'jpeg', 'webp'];
  if (supported.includes(named)) return named;

  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'glTF') return 'glb';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  const prefix = buffer.subarray(0, 512).toString('utf8').trimStart();
  if (prefix.startsWith('{') && /"asset"\s*:/.test(prefix)) return 'gltf';
  if (/^(v|o|g|mtllib|usemtl|#)\s/m.test(prefix)) return 'obj';
  if (/^solid\s/i.test(prefix) || contentType.includes('stl')) return 'stl';
  if (contentType.includes('gltf-binary') || contentType.includes('glb')) return 'glb';
  if (contentType.includes('gltf')) return 'gltf';
  if (contentType.includes('png')) return 'png';
  if (contentType.includes('webp')) return 'webp';
  if (contentType.includes('jpeg') || contentType.includes('jpg')) return 'jpg';
  return '';
}

@Controller()
export class RoomsController {
  constructor(
    private readonly createRoomUseCase: CreateRoomUseCase,
    private readonly listRoomsUseCase: ListRoomsUseCase,
    private readonly getRoomByIdUseCase: GetRoomByIdUseCase,
    @Inject(STORAGE_SERVICE_TOKEN)
    private readonly storageService: IStorageService,
  ) {}

  @Post('rooms')
  async createRoom(@Body() dto: CreateRoomDto) {
    return this.createRoomUseCase.execute(dto);
  }

  @Get('rooms')
  async listRooms() {
    return this.listRoomsUseCase.execute();
  }

  @Get('rooms/:id')
  async getRoomById(@Param('id') id: string) {
    return this.getRoomByIdUseCase.execute(id);
  }

  /**
   * Voz dos NPCs: Gemini TTS (GEMINI_TTS_MODEL, padrão gemini-3.8-flash-tts)
   * devolvendo WAV. Para poupar a cota, só gasta chamada nova nas respostas
   * de conversa com o jogador (prio=talk), a menos que GEMINI_TTS_SCOPE=all.
   * Falas já geradas saem do cache em disco de graça. Sem chave, sem cota ou
   * com erro, usa o serviço antigo (container `tts`, vozes do Edge).
   */
  @Get('tts/status')
  ttsStatus() {
    return { ...geminiTtsStatus(), scope: process.env.GEMINI_TTS_SCOPE === 'all' ? 'all' : 'talk' };
  }

  @Get('tts')
  async npcVoice(
    @Query('text') text: string,
    @Query('voice') voice: string,
    @Query('rate') rate: string,
    @Query('pitch') pitch: string,
    @Query('gvoice') gvoice: string,
    @Query('style') style: string,
    @Query('prio') prio: string,
    @Res() res: any
  ) {
    const clean = String(text || '').trim().slice(0, 400);
    if (!clean) throw new BadRequestException('Texto vazio');

    if (isGeminiTtsConfigured()) {
      const geminiReq = { text: clean, voice: gvoice || voice, style };
      const sendWav = (wav: Buffer) => {
        res.header('Content-Type', 'audio/wav');
        res.header('Cache-Control', 'public, max-age=86400');
        res.send(wav);
      };
      const cached = getCachedGeminiTts(geminiReq);
      if (cached) {
        sendWav(cached);
        return;
      }
      const spendQuota = prio === 'talk' || process.env.GEMINI_TTS_SCOPE === 'all';
      if (spendQuota) {
        try {
          const { wav } = await synthesizeGeminiTts(geminiReq);
          sendWav(wav);
          return;
        } catch (err: any) {
          if (!(err instanceof GeminiTtsUnavailable)) {
            console.warn('[TTS] Gemini falhou, usando voz reserva do Edge:', err?.message || err);
          }
        }
      }
    }

    const allowed = new Set([
      'pt-BR-AntonioNeural',
      'pt-BR-FranciscaNeural',
      'pt-PT-DuarteNeural',
      'pt-PT-RaquelNeural',
    ]);
    const v = allowed.has(voice) ? voice : 'pt-BR-AntonioNeural';
    const r = /^[+-]\d{1,2}%$/.test(rate || '') ? rate : '+0%';
    const p = /^[+-]\d{1,2}Hz$/.test(pitch || '') ? pitch : '+0Hz';
    const base = process.env.TTS_URL || 'http://tts:5050';
    const url = `${base}/tts?voice=${encodeURIComponent(v)}&rate=${encodeURIComponent(r)}&pitch=${encodeURIComponent(p)}&text=${encodeURIComponent(clean)}`;
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    } catch {
      res.status(503).send({ error: 'Serviço de voz indisponível' });
      return;
    }
    if (!response.ok) {
      res.status(502).send({ error: 'Falha ao gerar a voz' });
      return;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    res.header('Content-Type', 'audio/mpeg');
    res.header('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  }

  /**
   * Proxy para assets remotos (evita bloqueios de CORS em modelos 3D)
   */
  @Get('assets/proxy')
  async proxyAsset(@Query('url') urlStr: string, @Res() res: any) {
    if (!urlStr) {
      throw new BadRequestException('Parâmetro url é obrigatório');
    }
    try {
      const response = await fetch(decodeURIComponent(urlStr));
      if (!response.ok) {
        throw new NotFoundException(`Asset não encontrado no servidor de origem (${response.status})`);
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const contentType = response.headers.get('content-type') || 'application/octet-stream';
      res.header('Content-Type', contentType);
      res.header('Access-Control-Allow-Origin', '*');
      res.send(buffer);
    } catch (err: any) {
      throw new BadRequestException('Falha ao obter asset remoto: ' + err.message);
    }
  }

  /**
   * Serve os assets e modelos 3D armazenados localmente
   */
  @Get('assets/:key')
  async getAsset(@Param('key') rawKey: string, @Res() res: any) {
    if (!rawKey) {
      throw new BadRequestException('Chave do asset é obrigatória');
    }
    const cleanKey = path.basename(decodeURIComponent(rawKey));
    const uploadDir = path.resolve(process.cwd(), 'uploads');
    const filePath = path.join(uploadDir, cleanKey);

    if (!fs.existsSync(filePath)) {
      throw new NotFoundException(`Asset não encontrado: ${cleanKey}`);
    }

    const ext = cleanKey.split('.').pop()?.toLowerCase() || '';
    const isModel = ['stl', 'obj', 'glb', 'gltf'].includes(ext);
    const contentType = isModel
      ? (ext === 'glb' ? 'model/gltf-binary' : ext === 'gltf' ? 'model/gltf+json' : `model/${ext}`)
      : ext === 'png'
      ? 'image/png'
      : ext === 'webp'
      ? 'image/webp'
      : ext === 'jpg' || ext === 'jpeg'
      ? 'image/jpeg'
      : 'application/octet-stream';

    const fileBuffer = await fs.promises.readFile(filePath);
    res.header('Content-Type', contentType);
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(fileBuffer);
  }

  /**
   * Importa asset diretamente de uma URL e armazena localmente
   */
  @Post('assets/from-url')
  async importAssetFromUrl(@Body() body: { url: string; name?: string }) {
    if (!body?.url || typeof body.url !== 'string') {
      throw new BadRequestException('URL é obrigatória');
    }
    const targetUrl = body.url.trim();
    if (extractGoogleDriveFolderId(targetUrl)) {
      throw new BadRequestException(
        'Este link aponta para uma pasta do Google Drive. Liste a pasta e escolha um personagem.',
      );
    }
    try {
      const driveFileId = extractGoogleDriveFileId(targetUrl);
      const downloadUrl = driveFileId ? googleDriveDownloadUrl(driveFileId) : targetUrl;
      const parsedTarget = new URL(downloadUrl);
      if (!['http:', 'https:'].includes(parsedTarget.protocol)) {
        throw new Error('Somente URLs HTTP/HTTPS são aceitas.');
      }

      const response = await fetch(downloadUrl, {
        headers: driveFileId ? { 'User-Agent': 'RPG-Action-Drive-Importer/1.0' } : undefined,
      });
      if (!response.ok) {
        throw new NotFoundException(`Falha ao baixar asset da URL informada (${response.status})`);
      }
      const declaredSize = Number(response.headers.get('content-length') || 0);
      if (declaredSize > MAX_REMOTE_ASSET_BYTES) {
        throw new Error('O arquivo excede o limite de 500 MB.');
      }

      const responseType = response.headers.get('content-type') || '';
      if (responseType.includes('text/html')) {
        throw new Error(
          driveFileId
            ? 'O Google Drive retornou uma tela de login. Compartilhe o arquivo como "Qualquer pessoa com o link".'
            : 'A URL retornou uma página HTML em vez de um arquivo.',
        );
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > MAX_REMOTE_ASSET_BYTES) {
        throw new Error('O arquivo excede o limite de 500 MB.');
      }

      let filename = String(body.name || '').trim();
      if (!filename) {
        filename = filenameFromContentDisposition(response.headers.get('content-disposition')) || '';
      }
      try {
        const parsed = new URL(response.url || downloadUrl);
        const lastPart = path.basename(parsed.pathname);
        if (!filename && lastPart && lastPart.includes('.')) {
          filename = decodeURIComponent(lastPart);
        }
      } catch {
        // fallback
      }
      filename ||= 'asset';

      const ext = detectAssetExtension(buffer, filename, responseType);
      if (!ext) {
        throw new Error('Não foi possível identificar um modelo 3D ou imagem compatível nessa URL.');
      }
      if (!filename.toLowerCase().endsWith(`.${ext}`)) {
        filename = `${filename}.${ext}`;
      }

      const isModel = ['stl', 'obj', 'glb', 'gltf'].includes(ext);
      const isImage = ['png', 'webp', 'jpg', 'jpeg'].includes(ext);
      const contentType = isModel
        ? (ext === 'glb' ? 'model/gltf-binary' : ext === 'gltf' ? 'model/gltf+json' : `model/${ext}`)
        : isImage
        ? (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg')
        : 'application/octet-stream';

      const result = await this.storageService.upload(buffer, filename, contentType);
      return {
        assetId: result.key,
        name: filename,
        format: isImage ? 'image' : ext,
        url: result.url,
        size: result.size,
      };
    } catch (err: any) {
      throw new BadRequestException('Erro ao importar da URL: ' + err.message);
    }
  }

  /**
   * Lista modelos de uma pasta pública do Google Drive, incluindo subpastas.
   * Nenhum arquivo grande é baixado nesta etapa.
   */
  @Post('assets/drive-folder')
  async listDriveFolder(@Body() body: { url: string; refresh?: boolean }) {
    if (!body?.url || typeof body.url !== 'string') {
      throw new BadRequestException('URL da pasta é obrigatória');
    }
    try {
      const items = await listPublicGoogleDriveAssets(body.url.trim(), Boolean(body.refresh));
      return {
        folderId: extractGoogleDriveFolderId(body.url.trim()),
        count: items.length,
        items,
      };
    } catch (err: any) {
      throw new BadRequestException('Erro ao listar pasta do Google Drive: ' + err.message);
    }
  }

  /**
   * Baixa um JSON pequeno de rig/âncoras do Google Drive (ex.: *_anchors.json / *_rig.json).
   */
  @Get('assets/drive-json/:id')
  async getDriveJson(@Param('id') rawId: string) {
    const id = String(rawId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) {
      throw new BadRequestException('ID de arquivo do Google Drive inválido.');
    }
    try {
      const response = await fetch(googleDriveDownloadUrl(id), {
        headers: { 'User-Agent': 'RPG-Action-Drive-Importer/1.0' },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        throw new NotFoundException(`Arquivo JSON não encontrado no Drive (${response.status})`);
      }
      const text = await response.text();
      return JSON.parse(text);
    } catch (err: any) {
      throw new BadRequestException('Falha ao ler JSON de rig do Google Drive: ' + err.message);
    }
  }

  /**
   * Upload de Modelos 3D (STL, OBJ, GLB) e Imagens para PostgreSQL / Storage
   */
  @Post('assets')
  async uploadAsset(@Body() body: { name: string; format?: string; dataBase64: string }) {
    if (!body.name || !body.dataBase64) {
      throw new BadRequestException('Nome e dataBase64 são obrigatórios');
    }

    const cleanBase64 = body.dataBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');

    const ext = body.name.split('.').pop()?.toLowerCase() || body.format || 'png';
    const isModel = ['stl', 'obj', 'glb', 'gltf'].includes(ext);
    const contentType = isModel ? `model/${ext}` : ext === 'webp' ? 'image/webp' : 'image/png';

    const result = await this.storageService.upload(buffer, body.name, contentType);
    return {
      assetId: result.key,
      name: body.name,
      format: ext,
      url: result.url,
      size: result.size,
    };
  }

  /**
   * Upload em partes (chunks) para modelos 3D grandes (.OBJ, .STL, .GLB),
   * evitando erro HTTP 413 em proxies (Nginx / Cloudflare Tunnel).
   */
  @Post('assets/chunk')
  async uploadAssetChunk(
    @Body()
    body: {
      uploadId: string;
      chunkIndex: number;
      totalChunks: number;
      name: string;
      format?: string;
      dataBase64: string;
    }
  ) {
    if (!body?.uploadId || !body?.name || typeof body.dataBase64 !== 'string') {
      throw new BadRequestException('Dados do chunk incompletos');
    }
    const safeUploadId = String(body.uploadId).replace(/[^a-zA-Z0-9_-]/g, '');
    const chunkIndex = Number(body.chunkIndex);
    const totalChunks = Number(body.totalChunks);
    if (
      !safeUploadId ||
      !Number.isInteger(chunkIndex) ||
      !Number.isInteger(totalChunks) ||
      chunkIndex < 0 ||
      totalChunks < 1 ||
      chunkIndex >= totalChunks
    ) {
      throw new BadRequestException('Índices de chunk inválidos');
    }

    const uploadDir = path.resolve(process.cwd(), 'uploads');
    const tmpDir = path.join(uploadDir, '.chunks');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    const tmpFile = path.join(tmpDir, `${safeUploadId}.part`);
    const chunkBuf = Buffer.from(
      body.dataBase64.replace(/^data:[^;]+;base64,/, ''),
      'base64'
    );

    if (chunkIndex === 0) {
      await fs.promises.writeFile(tmpFile, chunkBuf);
    } else {
      await fs.promises.appendFile(tmpFile, chunkBuf);
    }

    if (chunkIndex < totalChunks - 1) {
      return { done: false, received: chunkIndex + 1, totalChunks };
    }

    const ext = body.name.split('.').pop()?.toLowerCase() || body.format || 'glb';
    const safeName = path.basename(body.name).replace(/[^a-zA-Z0-9._-]/g, '_');
    const key = `${Date.now()}-${safeName}`;
    const finalPath = path.join(uploadDir, key);
    const stat = await fs.promises.stat(tmpFile);
    await fs.promises.rename(tmpFile, finalPath);

    return {
      done: true,
      assetId: key,
      name: body.name,
      format: ext,
      url: `/uploads/${key}`,
      size: stat.size,
    };
  }
}
