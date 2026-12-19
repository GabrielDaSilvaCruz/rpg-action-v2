# Documentação do Sistema — RPG Ação v2 (Virtual Tabletop 3D)

## 1. Visão Geral

O **RPG Ação v2** é uma plataforma de **Virtual Tabletop (VTT) 3D em tempo real** inspirada em TaleSpire, desenvolvida para mesas de RPG de mesa online com suporte a múltiplos cenários simultâneos, miniaturas e objetos 3D customizados (`.GLB`, `.GLTF`, `.OBJ`, `.STL` e Tazos de imagem), fichas de personagem completas, combate com efeitos visuais e dados físicos 3D, trilha sonora sincronizada via YouTube, voz/vídeo WebRTC e assistente de IA multimodal (texto + imagem).

---

## 2. Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Three.js (`GLTFLoader`, `DRACOLoader`, `MeshoptDecoder`, `OBJLoader`, `STLLoader`), Lucide Icons |
| **Backend** | NestJS, Fastify, WebSockets (`ws`), Prisma ORM, TypeScript |
| **Banco de Dados & Cache** | PostgreSQL 16 (persistência de salas, usuários, fichas, credenciais de IA e assets), Redis 7 (cache/sessões) |
| **Proxy & Exposição** | Nginx (`gateway`, porta `8080`) + Cloudflare Tunnel (`cloudflared`) |
| **Integrações** | Firebase Auth/Firestore (sincronização opcional em nuvem), WebRTC (voz/vídeo P2P), Provedores de IA (Google Gemini, OpenAI, Anthropic, Groq, OpenRouter, Kafox e endpoints OpenAI-compatible) |
| **Infraestrutura** | Docker & Docker Compose (`rpg_v2_*`) |

---

## 3. Arquitetura do Sistema

```mermaid
flowchart LR
    User["Navegador (Mestre / Jogadores)\nNext.js + React + Three.js"] -->|HTTP / WebSocket| Tunnel["Cloudflare Tunnel / Nginx Gateway :8080"]
    Tunnel -->|/| FE["Frontend Container\nNext.js :3000"]
    Tunnel -->|/api e /ws| BE["Backend Container\nNestJS + Fastify :3001"]
    BE --> PG["PostgreSQL 16\n(Salas, Usuários, Fichas, IA)"]
    BE --> RD["Redis 7\n(Cache / Estado)"]
    BE --> Storage["Storage Local\nbackend/uploads/"]
    BE -->|HTTPS| AI["Provedores de IA\nGemini / OpenAI / Anthropic / Groq / OpenRouter / Kafox"]
    User <-->|P2P WebRTC| User
```

### Serviços no `docker-compose.yml`

| Container | Serviço | Porta Host | Função |
| :--- | :--- | :--- | :--- |
| `rpg_v2_frontend` | `frontend` | `3000` | Interface Web + Motor 3D Three.js |
| `rpg_v2_backend` | `backend` | `3001` | API REST, WebSocket de tempo real e Proxy de IA/Assets |
| `rpg_v2_gateway` | `gateway` | `8080` | Nginx unificando Frontend (`/`) + API (`/api`) + WebSocket (`/ws`) |
| `rpg_v2_tunnel` | `tunnel` | — | Cloudflare Tunnel expondo `http://gateway:8080` na internet |
| `rpg_v2_postgres` | `postgres` | `15432` | Banco relacional PostgreSQL 16 |
| `rpg_v2_redis` | `redis` | `16379` | Redis 7 |

---

## 4. Estrutura do Projeto

```text
rpg-action-v2/
├── docker-compose.yml
├── nginx/
│   └── nginx.conf                   # Proxy reverso (upload até 500 MB, timeout 300s, WS)
├── backend/
│   ├── prisma/schema.prisma         # Modelos User, Room, Character, AiProviderCredential, Asset
│   └── src/
│       ├── main.ts                  # Bootstrap Fastify (bodyLimit 500 MB)
│       ├── infra/storage/           # Armazenamento local e sanitização de arquivos
│       └── modules/
│           ├── auth/                # Registro, login e JWT
│           ├── rooms/               # API de salas, upload normal/chunked de assets e Gateway WS
│           └── ai/                  # Criptografia AES de chaves e integração multi-provedor de IA
└── frontend/
    └── src/
        ├── App.tsx                  # Orquestração da sala, estado por cena, WebSocket e atalhos globais
        ├── types/vtt.ts             # Tipos compartilhados (RoomState, RoomScene, MiniatureData, etc.)
        ├── components/
        │   ├── TabletopViewport.tsx # Cena Three.js, câmeras, iluminação, clima, seleção 3D, dados 3D e ataques
        │   ├── TabletopHUD.tsx      # Interface do Mestre e Jogador, busca, guias e painéis
        │   ├── AIAssistantDialog.tsx# Painel lateral de IA (mapas, fichas, visão por imagem)
        │   ├── CharacterSheetModal.tsx # Ficha de personagem/monstro e rolagem de ataques/dano
        │   ├── BoardContextMenu.tsx # Menu de clique direito no tabuleiro
        │   ├── ModelPreview3D.tsx   # Pré-visualização 3D durante importação de modelos
        │   ├── VoiceVideoDock.tsx   # Voz e vídeo WebRTC
        │   ├── YouTubeSyncPlayer.tsx# Trilha sonora sincronizada
        │   └── EntryLobby.tsx       # Tela inicial de entrada na sala
        ├── engine/
        │   ├── modelNormalizer.ts   # Loader GLB/OBJ/STL, deduplicação de cache, redução de texturas (>1024px)
        │   ├── dice3d.ts            # Dados físicos 3D (d4, d6, d8, d10, d12, d20, d100)
        │   ├── proceduralModels.ts  # Modelos procedurais, bases e props de terreno
        │   ├── proceduralTextures.ts# Texturas procedurais do tabuleiro
        │   ├── annotationBuilder.ts # Marcadores 3D, áreas e portais
        │   ├── rulerBuilder.ts      # Régua de medição 3D
        │   ├── tazoTokenBuilder.ts  # Tokens 3D a partir de imagens
        │   ├── audioSynth.ts        # Efeitos sonoros sintetizados (dados, passos, explosões)
        │   └── webrtcManager.ts     # Gerenciador WebRTC P2P
        ├── services/
        │   ├── aiAssistant.ts       # Cliente HTTP do módulo de IA
        │   └── firestoreSync.ts     # Backup/restauração opcional via Firestore
        └── utils/
            ├── aiScenario.ts        # Parser de planos JSON de mapa e ficha gerados por IA
            ├── sheetTemplates.ts    # Templates D&D 5e e parser de fórmulas de dados (ex: 3d10+2)
            ├── collision.ts         # Regras de colisão por tile invisível
            ├── distanceRules.ts     # Cálculo de distância na grade
            ├── mapPresets.ts        # Estado inicial vazio do mapa
            ├── assetCatalog.ts      # Contrato vazio para o futuro catálogo de cenários
            ├── scenarioStorage.ts   # Salvar/sobrescrever/exportar cenários localmente
            └── actorStorage.ts      # Biblioteca pessoal de personagens e monstros
```

---

## 5. Funcionalidades Principais

### 5.1 Tabuleiro 3D & Multi-Cenários
- **Múltiplos mapas ativos na mesma sala**: cada cena (`RoomScene`) possui grade própria (`cols × rows`), terrenos, elevações, portais/marcadores, música e atmosfera independentes.
- **Isolamento estrito por cenário**: personagens, monstros, objetos 3D e portais são filtrados pelo cenário ativo (`sceneFilteredRoomState`), evitando mistura entre mapas.
- **Portais de transferência**: sempre exigem confirmação do jogador antes de mover o personagem para outro cenário.
- **Blocos invisíveis de colisão**: objetos 3D não bloqueiam automaticamente; o Mestre controla exatamente onde há bloqueio pintando tiles de colisão (com visualização `👁 Colisões` e suporte a elevação).
- **ID curto visível (`#XXXX`)** em cada item, personagem, monstro e portal, com clique para copiar o ID completo e lista rápida de itens do cenário atual.

### 5.2 Céu, Iluminação e Clima por Cenário
O Mestre pode trocar a atmosfera 3D de cada cenário em tempo real na aba **Mapa & Terreno**:
- **🌌 Estrelado**: céu noturno com 650 estrelas cintilando e luar suave.
- **☀️ Ensolarado**: céu azul, sol brilhante com halo e luz solar intensa.
- **🌅 Pôr do Sol**: entardecer alaranjado com sol baixo e luz quente.
- **🕯️ Sinistro**: lua de sangue, névoa roxa espessa, luz bruxuleante e esporos flutuantes.
- **🌫️ Névoa**: neblina densa acinzentada e luz difusa.
- **❄️ Neve**: clima invernal com flocos de neve 3D caindo continuamente.

### 5.3 Câmeras e Interação 3D
- **Modos de câmera**: **Topo**, **3D** e **Ombro** (3ª pessoa acompanhando o personagem selecionado).
- **Iluminação de seleção (somente Mestre)**: ao selecionar ou mover um item/portal no modo Mestre, o modelo recebe destaque emissivo (sem afetar cópias duplicadas) e uma luz pontual pulsante. No modo Jogador, apenas o anel discreto no chão é exibido.
- **Seleção em Área (Mestre)**: arraste no mapa 3D para selecionar vários objetos/miniaturas, mover juntos com `WASD`, girar o grupo inteiro em torno do centro (`Q`/`E`), copiar/colar (`Ctrl+C`/`Ctrl+V`) ou remover (`Delete`).

### 5.4 Combate, Fichas e Dados Físicos 3D
- **Fichas completas**: PV, CA, deslocamento, iniciativa, atributos, ataques, magias, inventário e notas.
- **Fórmulas múltiplas de dados (`NdX+M`)**: suporta rolagens como `3d10`, `2d6+4`, `1d20+5`. O backend gera cada dado individualmente (`rolls: [a, b, c]`) e o tabuleiro 3D lança todos os dados físicos correspondentes simultaneamente.
- **Modo Atacar**: mira com linha reta vermelha no 3D, raio energético, projétil, explosão com onda de choque e som sintetizado, sincronizado para toda a mesa, além de rolagem automática de acerto e dano pela ficha.

### 5.5 Importação 3D & Otimização de Memória
- **Upload em chunks (`POST /api/assets/chunk`)**: arquivos grandes (`.GLB`, `.OBJ`, `.STL`) são enviados em blocos de 3 MB, contornando limites de proxy como Cloudflare (100 MB/requisição).
- **Catálogo do Google Drive**: uma pasta pública pode ser percorrida recursivamente; a interface lista os modelos e só copia para o storage o personagem escolhido. Links individuais `/file/d/.../view` também são convertidos automaticamente em download.
- **Detecção automática de formato** pelos bytes iniciais e suporte a **Draco** + **Meshopt** + ajuste de rotação em X/Y/Z na importação.
- **Otimização de RAM/VRAM (`modelNormalizer.ts`)**:
  - Deduplicação total de downloads e parses simultâneos (`inFlightModelLoads` / `inFlightModelParses`): múltiplas cópias do mesmo `.GLB` baixam e fazem parse apenas **1 vez**.
  - Redução automática de texturas maiores que `1024×1024` (`downscaleOversizedTextures`), economizando até 75–90% de memória GPU em modelos gerados por IA.
  - Liberação imediata do `ArrayBuffer` bruto após o parse e descarte completo de texturas ao limpar o cache.

### 5.6 Assistente de IA Integrado
- Painel lateral não bloqueante com suporte a **Google Gemini, OpenAI, Anthropic, Groq, OpenRouter, Kafox** e endpoints compatíveis.
- Chaves de API são criptografadas no backend (`AES-256-GCM`) usando `AI_CREDENTIAL_ENCRYPTION_KEY`.
- Suporte multimodal (anexo ou `Ctrl+V` de imagens de referência comprimidas no navegador).
- Permite **criar/editar mapas inteiros ou parciais**, **duplicar objetos já existentes na cena**, **criar/atualizar fichas de personagem** e **desfazer** alterações.

---

## 6. Atalhos de Teclado e Controles

| Atalho / Controle | Ação | Disponibilidade |
| :--- | :--- | :--- |
| **`F`** | Abrir / fechar a ficha do personagem (selecionado ou próprio herói) | Todos |
| **`W A S D`** / **Setas** | Mover miniatura / objeto selecionado casa a casa | Todos |
| **`Q` / `E`** | Girar 90° (esquerda / direita) — gira grupo inteiro em seleção múltipla | Todos |
| **`Espaço`** | Pegar / soltar miniatura | Todos |
| **`M`** | Ativar / desativar régua de distância | Todos |
| **`H`** | Ocultar / mostrar painel inferior | Todos |
| **`Ctrl+C` / `Ctrl+V`** | Copiar e colar miniatura, portal ou grupo selecionado | Mestre |
| **`Ctrl+Z` / `Ctrl+Y`** | Desfazer / refazer alterações do mapa | Mestre |
| **`Delete`** | Remover item, portal ou grupo selecionado | Mestre |
| **Botão Direito + Arrastar** | Girar câmera 3D | Todos |
| **Scroll do Mouse** | Aproximar / afastar zoom | Todos |

---

## 7. API REST e Eventos WebSocket

### 7.1 Endpoints REST (`/api/...`)

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Cria conta de usuário |
| `POST` | `/api/auth/login` | Autentica e retorna token JWT |
| `GET` | `/api/rooms` | Lista salas cadastradas |
| `POST` | `/api/rooms` | Cria nova sala |
| `GET` | `/api/rooms/:id` | Retorna estado persistido de uma sala |
| `POST` | `/api/assets` | Upload direto de modelo 3D ou imagem |
| `POST` | `/api/assets/chunk` | Upload fatiado em chunks (3 MB) para arquivos grandes |
| `POST` | `/api/assets/from-url` | Baixa e salva modelo 3D a partir de URL remota |
| `POST` | `/api/assets/drive-folder` | Lista modelos de uma pasta pública do Google Drive e suas subpastas |
| `GET` | `/api/assets/:key` | Serve arquivo 3D/imagem salvo |
| `GET` | `/api/assets/proxy?url=...` | Proxy seguro para assets externos |
| `GET` | `/api/ai/settings` | Lista provedores de IA configurados do usuário |
| `PUT` | `/api/ai/settings` | Salva/atualiza chave (criptografada), modelo e URL base |
| `DELETE` | `/api/ai/settings/:provider` | Remove credencial de um provedor |
| `POST` | `/api/ai/chat` | Envia prompt + contexto da mesa (+ imagem opcional) para a IA |

### 7.2 Principais Eventos WebSocket (`/ws?room=CODIGO`)
- **Usuários**: `user:join`, `room:state`
- **Mapa & Cenas**: `tile:paint`, `map:restore`, `scene:create`, `scene:update` (inclui `environment`, `tiles`, `annotations`), `scene:delete`, `scene:switch`
- **Miniaturas & Objetos**: `mini:create`, `mini:move`, `mini:update`, `mini:delete`
- **Marcadores & Portais**: `annotation:create`, `annotation:update`, `annotation:delete`
- **Combate & Dados**: `dice:roll` (`die`, `modifier`, `count`, `label` -> retorna `rolls[]`, `result`, `total`), `attack:trigger` / `attack:triggered`, `combat:update`
- **Régua, Música & WebRTC**: `ruler:update`, `music:control`, sinalização WebRTC (`webrtc:*`)

---

## 8. Modelo de Dados (Prisma / PostgreSQL)

Definido em [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma):
- **`User` (`users`)**: conta de autenticação (`id`, `email`, `name`, `password`), relação com salas, fichas e credenciais de IA.
- **`Room` (`rooms`)**: estado completo da mesa (`roomId`, `presetName`, `cols`, `rows`, `tiles`, `miniatures`, `annotations`, `scenes`, `activeSceneId`, `rulers`, `music`, `recentRolls`, `combat`).
- **`Character` (`characters`)**: fichas salvas (`name`, `system`, `data` em JSON).
- **`AiProviderCredential` (`ai_provider_credentials`)**: chave criptografada (`encryptedApiKey`), `provider`, `model`, `baseUrl` por usuário.
- **`Asset` (`assets`)**: metadados de arquivos 3D/imagem enviados (`format`, `contentType`, `url`, `size`).

---

## 9. Instalação, Configuração e Execução

### 9.1 Variáveis de Ambiente (`backend/.env`)
Baseadas em `backend/.env.example`:
```env
PORT=3001
DATABASE_URL="postgresql://rpg_user:rpg_secret@postgres:5432/rpg_action_db?schema=public"
REDIS_HOST=redis
REDIS_PORT=6379
JWT_SECRET="troque-por-um-segredo-forte"
AI_CREDENTIAL_ENCRYPTION_KEY="chave-hexadecimal-de-64-caracteres"
STORAGE_DRIVER=local
```

### 9.2 Comandos Principais (Docker Compose)
```bash
# Subir toda a stack (Postgres, Redis, Backend, Frontend, Nginx e Tunnel)
docker compose up -d --build

# Reiniciar apenas o backend após alterações no servidor ou .env
docker compose restart backend

# Reiniciar o gateway Nginx após alterações em nginx/nginx.conf
docker compose restart gateway

# Ver URL pública gerada pelo Cloudflare Tunnel
docker compose logs tunnel | grep trycloudflare

# Ver logs em tempo real do backend
docker compose logs -f backend
```

### 9.3 Acessos Locais
- **Frontend direto**: `http://localhost:3000/?room=MESA-01`
- **Gateway unificado (Nginx)**: `http://localhost:8080/?room=MESA-01`
- **Backend API**: `http://localhost:3001/api`

---

## 10. Recomendações para Produção e Escala

1. **Armazenamento externo de modelos 3D**: migrar os uploads `.GLB` do disco local para **Cloudflare R2** (custo zero de banda de saída) ou S3 + CDN para evitar alto custo de tráfego quando muitos jogadores entrarem juntos.
2. **Otimização de arquivos `.GLB`**: comprimir modelos pesados (50–80 MB) com Draco + WebP (ex.: `gltf-transform optimize`) para reduzir o tamanho para ~4–10 MB.
3. **Voz/Vídeo para salas grandes (8+ pessoas)**: substituir WebRTC P2P mesh por um servidor SFU dedicado (ex.: **LiveKit**).
4. **Dimensionamento mínimo recomendado**:
   - **Até ~20 jogadores**: 2 vCPU · 4 GB RAM · 40 GB SSD.
   - **50–150 jogadores**: 4 vCPU · 8 GB RAM · 80 GB SSD + Cloudflare R2 para assets.
