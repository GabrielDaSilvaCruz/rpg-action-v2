# Documentação do Sistema — RPG Ação v2 (Virtual Tabletop 3D)

## 1. Visão Geral

O **RPG Ação v2** (**SpireTable 3D**) é uma plataforma de **Virtual Tabletop (VTT) 3D em tempo real** inspirada em TaleSpire, desenvolvida para mesas de RPG de mesa online com:
- múltiplos cenários simultâneos com transições de porta 3D e telas de carregamento;
- miniaturas e objetos 3D customizados (`.GLB`, `.GLTF`, `.OBJ`, `.STL` e Tazos de imagem), personagens modulares Quaternius e sistema de auto-rigging/animação esquelética;
- combate por turnos cinematográfico sincronizado com fichas completas, inventário 3D, efeitos de ataque e dados físicos 3D;
- NPCs autônomos controlados por IA no servidor (movimentação, diálogo híbrido NLP/LLM/RAG e voz via Gemini TTS + Edge TTS);
- trilha sonora sincronizada via YouTube, voz/vídeo WebRTC P2P e assistente de IA multimodal (texto + imagem).

---

## 2. Stack Tecnológica

| Camada | Tecnologias |
| :--- | :--- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Three.js (`GLTFLoader`, `DRACOLoader`, `MeshoptDecoder`, `OBJLoader`, `STLLoader`, `SkeletonUtils`), Lucide Icons |
| **Backend** | NestJS, Fastify, WebSockets (`ws`), Prisma ORM, TypeScript |
| **Banco de Dados & Cache** | PostgreSQL 16 (salas, usuários, fichas, credenciais de IA e assets), Redis 7 (cache/sessões) |
| **Voz (TTS)** | Gemini TTS (`gemini-3.8-flash-tts`, com cache em disco) + serviço Python local **Edge TTS** (`aiohttp` + `edge-tts`, porta `5050`) + biblioteca de vozes SFX |
| **IA Local & Nuvem** | Ollama local via ponte Nginx (`ollama-proxy :11435`, LLM + embeddings `nomic-embed-text` para RAG) e provedores em nuvem (Google Gemini, OpenAI, Anthropic, Groq, OpenRouter, Kafox e endpoints OpenAI-compatible) |
| **Proxy & Exposição** | Nginx (`gateway`, porta `8080`) + Cloudflare Tunnel (`cloudflared`) |
| **Integrações** | Firebase Auth/Firestore (sincronização opcional em nuvem), WebRTC (voz/vídeo P2P com suporte a STUN/TURN), Google Drive (catálogo público de modelos 3D) |
| **Infraestrutura** | Docker & Docker Compose (`rpg_v2_*`, sub-rede dedicada `10.200.0.0/24`) |

---

## 3. Arquitetura do Sistema

```mermaid
flowchart LR
    User["Navegador (Mestre / Jogadores)\nNext.js + React + Three.js"] -->|HTTP / WebSocket| Tunnel["Cloudflare Tunnel / Nginx Gateway :8080"]
    Tunnel -->|/| FE["Frontend Container\nNext.js :3000"]
    Tunnel -->|/api, /ws, /uploads| BE["Backend Container\nNestJS + Fastify :3001"]
    BE --> PG["PostgreSQL 16\n(Salas, Usuários, Fichas, IA, Assets)"]
    BE --> RD["Redis 7\n(Cache / Estado)"]
    BE --> Storage["Storage Local\nbackend/uploads/ (+ tts-cache)"]
    BE -->|HTTP| TTS["Edge TTS Container\nPython aiohttp :5050"]
    BE -->|HTTP :11435| OllamaProxy["Ollama Proxy\nHost GPU :11434"]
    BE -->|HTTPS| AI["Provedores de IA & Gemini TTS\nGemini / OpenAI / Anthropic / Groq / OpenRouter / Kafox"]
    User <-->|P2P WebRTC| User
```

### Serviços no `docker-compose.yml`

| Container | Serviço | Porta Host (padrão) | Função |
| :--- | :--- | :--- | :--- |
| `rpg_v2_frontend` | `frontend` | `3000` (`FRONTEND_PORT`) | Interface Web + Motor 3D Three.js |
| `rpg_v2_backend` | `backend` | `3001` (`BACKEND_PORT`) | API REST, WebSocket de tempo real, IA de NPCs, Combate e Proxy de IA/Assets/TTS |
| `rpg_v2_gateway` | `gateway` | `8080` (`GATEWAY_PORT`) | Nginx unificando Frontend (`/`), API (`/api`), WebSocket (`/ws`) e uploads (`/uploads`) |
| `rpg_v2_tts` | `tts` | `5050` (`TTS_PORT`) | Serviço Python (`edge-tts`) para síntese de voz reserva dos NPCs com cache LRU |
| `rpg_v2_ollama_proxy` | `ollama-proxy` | `11435` (`network_mode: host`) | Ponte Nginx expondo o Ollama do host (`127.0.0.1:11434`) para o container `backend` |
| `rpg_v2_tunnel` | `tunnel` | — | Cloudflare Tunnel expondo `http://gateway:8080` na internet |
| `rpg_v2_postgres` | `postgres` | `15432` (`POSTGRES_PORT`) | Banco relacional PostgreSQL 16 |
| `rpg_v2_redis` | `redis` | `16379` (`REDIS_PORT`) | Redis 7 |

---

## 4. Estrutura do Projeto

```text
rpg-action-v2/
├── docker-compose.yml               # Orquestração completa dos 8 serviços e rede 10.200.0.0/24
├── .env.example                     # Variáveis de ambiente da raiz (Docker Compose)
├── README.md
├── docs/
│   └── DOCUMENTACAO.md              # Documentação técnica completa
├── nginx/
│   ├── nginx.conf                   # Proxy reverso (upload até 500 MB, timeout 300s, WS)
│   └── ollama-proxy.conf            # Ponte local 127.0.0.1:11434 -> :11435 para Ollama
├── tts/
│   ├── Dockerfile                   # Container Python do serviço Edge TTS
│   └── server.py                    # Servidor HTTP mínimo (/tts e /health) com cache LRU
├── scripts/
│   ├── generate-catalog-lods.sh     # Geração de LODs (medium/low) + compressão Draco via gltf-transform
│   └── generate-catalog-versions.mjs# Versionamento automático dos assets do catálogo
├── tools/                           # Pipelines auxiliares de Blender, UniRig e Trellis2 (Colab/Remoto)
├── backend/
│   ├── .env.example                 # Variáveis de ambiente do Backend (DB, JWT, IA, Ollama, TTS)
│   ├── prisma/schema.prisma         # Modelos User, Room, Character, AiProviderCredential, Asset
│   └── src/
│       ├── main.ts                  # Bootstrap Fastify (bodyLimit configurável, CORS, uploads)
│       ├── core/contracts/          # Interfaces de domínio (repositórios e storage)
│       ├── infra/
│       │   ├── database/            # Implementações Prisma (Room, User)
│       │   └── storage/             # Armazenamento local e sanitização de arquivos
│       └── modules/
│           ├── auth/                # Registro, login e JWT
│           ├── ai/                  # Criptografia AES-256-GCM de chaves e integração multi-provedor + Ollama
│           └── rooms/
│               ├── rooms.controller.ts  # Salas, uploads normais/chunked, Google Drive e proxy TTS
│               ├── rooms.gateway.ts     # Gateway WebSocket (mapa, combate por turnos, inventário, NPCs, WebRTC)
│               ├── combat-rules.ts      # Regras de deslocamento, alcance, parser de dados e bônus de ataque
│               ├── google-drive.ts      # Listagem recursiva e resolução de arquivos do Google Drive
│               └── npc-ai/
│                   ├── npc-ai.controller.ts   # Máquina de estados autônoma de NPCs no servidor
│                   ├── npc-dialogue.service.ts# Diálogos e decisões generativas (LLM/NLP/RAG)
│                   ├── npc-nlp.ts             # Classificador NLP local em PT-BR (0 ms / 0% GPU)
│                   ├── npc-rag.ts             # RAG por personagem com embeddings Ollama (nomic-embed-text)
│                   ├── npc-personality.ts     # Perfis sociais, personalidades e falas de reserva
│                   ├── npc-speech-policy.ts   # Políticas e limites de tamanho das falas
│                   ├── gemini-tts.ts          # Síntese Gemini TTS (PCM -> WAV, cache em disco e disjuntor)
│                   └── collision.ts           # Verificação de colisões de células/objetos no servidor
└── frontend/
    ├── .env.example                 # Variáveis de ambiente do Frontend (URLs, WebRTC, Firebase)
    ├── public/
    │   ├── loading/                 # Artes de carregamento (citadel.jpg, village.jpg, forest.jpg)
    │   ├── models/quaternius/       # Personagens modulares, armas, roupas, props e animações UAL1/UAL2
    │   └── sfx/voices/              # Amostras de vozes SFX (goblin, human, monster, undead)
    └── src/
        ├── App.tsx                  # Orquestração da sala, cenas, combate, WebSocket, interações e atalhos
        ├── types/vtt.ts             # Tipos compartilhados (RoomState, CombatState, RigConfig, ModularEquipmentConfig, etc.)
        ├── app/
        │   ├── page.tsx             # Entrada principal do VTT
        │   ├── rig-audit/page.tsx   # Ferramenta de auditoria visual de auto-rig do catálogo 3D
        │   └── api/rig-audit-save/  # Rota interna para salvar métricas de auditoria de rig
        ├── components/
        │   ├── TabletopViewport.tsx      # Cena Three.js, câmeras, iluminação, clima, seleção 3D, combate e dados 3D
        │   ├── TabletopHUD.tsx           # Interface do Mestre e Jogador, camadas de seleção, catálogo e painéis
        │   ├── CombatOverlay.tsx         # HUD de combate por turnos cinematográfico (iniciativa, ações, QTE de dados)
        │   ├── InventoryModal.tsx        # Bolsa 3D (equipar armas/armaduras, poções, pegar/soltar/entregar itens)
        │   ├── ModularCustomizerModal.tsx# Customizador de personagens modulares Quaternius (raça, cabelo, equipamento)
        │   ├── RigMapperModal.tsx        # Mapeador manual de juntas (landmarks) para auto-rig humanoide
        │   ├── InteractPrompt.tsx        # Prompt de interação em proximidade estilo Skyrim ([Enter] / [G])
        │   ├── NpcTalkBox.tsx            # Caixa de diálogo direto com NPCs no tabuleiro
        │   ├── DoorTransitionOverlay.tsx # Transição com porta 3D procedural e carrossel de carregamento de cenários
        │   ├── DiceRollToast.tsx         # Notificações visuais das rolagens de dados
        │   ├── DieShapeIcon.tsx          # Ícones vetoriais de dados (d4..d100)
        │   ├── AIAssistantDialog.tsx     # Painel lateral de IA (mapas, fichas, visão por imagem)
        │   ├── AiScenarioPreview.tsx     # Pré-visualização de planos de cenário gerados pela IA
        │   ├── CharacterSheetModal.tsx   # Ficha de personagem/monstro e rolagem de ataques/dano
        │   ├── BoardContextMenu.tsx      # Menu de clique direito no tabuleiro
        │   ├── ModelPreview3D.tsx        # Pré-visualização 3D durante importação/inventário
        │   ├── VoiceVideoDock.tsx        # Voz e vídeo WebRTC
        │   ├── YouTubeSyncPlayer.tsx     # Trilha sonora sincronizada
        │   └── EntryLobby.tsx            # Tela inicial de entrada na sala
        ├── engine/
        │   ├── modelNormalizer.ts        # Loader GLB/OBJ/STL, deduplicação de cache e redução de texturas (>1024px)
        │   ├── modularCharacter.ts       # Montagem modular Quaternius (raças, cabelos, armas, roupas + UAL1/UAL2)
        │   ├── autoRig.ts                # Auto-rig humanoide de 24 ossos com skinning e animações procedurais
        │   ├── nativeSkeletonAnimator.ts # Animador procedural para esqueletos nativos (UniRig, Mixamo, UE, Blender, XPMSSE)
        │   ├── skyEnvironments.ts        # Céus, iluminação, clima, efeitos atmosféricos e 3 interiores 3D modulares
        │   ├── proceduralTextures.ts     # Texturas procedurais PBR com bump e normal maps (filtro Sobel)
        │   ├── proceduralModels.ts       # Modelos procedurais, bases e props de terreno
        │   ├── dice3d.ts                 # Dados físicos 3D (d4, d6, d8, d10, d12, d20, d100)
        │   ├── annotationBuilder.ts      # Marcadores 3D, áreas e portais
        │   ├── rulerBuilder.ts           # Régua de medição 3D
        │   ├── tazoTokenBuilder.ts       # Tokens 3D a partir de imagens
        │   ├── audioSynth.ts             # Efeitos sonoros sintetizados e reprodução de vozes SFX
        │   └── webrtcManager.ts          # Gerenciador WebRTC P2P com suporte a STUN/TURN configuráveis
        ├── services/
        │   ├── aiAssistant.ts            # Cliente HTTP do módulo de IA
        │   └── firestoreSync.ts          # Backup/restauração opcional via Firestore
        └── utils/
            ├── assetCatalog.ts           # Catálogo curado de modelos 3D (personagens, monstros, construções, props)
            ├── mapPresets.ts             # Presets de mapas (demo_world multi-cenas, Arcádia, Pirta, Arne, Subméria, blank)
            ├── combatTurns.ts            # Utilitários de turnos, alcance e deslocamento em combate
            ├── interactTargets.ts        # Detecção de alvos interativos próximos (NPCs, camas, assentos, portas, itens)
            ├── npcTts.ts                 # Cliente de voz dos NPCs (fila de áudio via /api/tts com fallback SFX)
            ├── portraitSnapshot.ts       # Captura e cache de retratos 3D de miniaturas para HUD/combate
            ├── aiScenario.ts             # Parser de planos JSON de mapa e ficha gerados por IA
            ├── sheetTemplates.ts         # Templates D&D 5e e parser de fórmulas de dados (ex: 3d10+2)
            ├── collision.ts              # Regras de colisão por tile e bounding boxes de objetos
            ├── distanceRules.ts          # Cálculo de distância na grade (D&D 5e, alternado, euclidiano)
            ├── driveRig.ts               # Resolução de rigs/arquivos auxiliares vindos do Google Drive
            ├── humanoidRig.ts            # Estruturas auxiliares de rig humanoide
            ├── backendUrl.ts             # Detecção automática de URL HTTP/WS (local, gateway Nginx ou domínio público)
            ├── scenarioStorage.ts        # Salvar/sobrescrever/exportar cenários localmente
            └── actorStorage.ts           # Biblioteca pessoal de personagens e monstros
```

---

## 5. Funcionalidades Principais

### 5.1 Tabuleiro 3D, Multi-Cenários e Texturas Procedurais
- **Múltiplos mapas ativos na mesma sala**: cada cena (`RoomScene`) possui grade própria (`cols × rows`), terrenos, elevações, portais/marcadores, música e atmosfera independentes.
- **Presets de mundo (`mapPresets.ts`)**: inclui o mundo demonstrativo multi-cenas `demo_world` (conectando **Cidade Branca de Arcádia**, **Grande Floresta de Pirta**, **Vila de Arne & Taverna** e **Subméria** por portais), além de mapas individuais e `blank`.
- **Transições cinematográficas (`DoorTransitionOverlay.tsx`)**: ao atravessar portas/portais ou carregar cenários, exibe uma animação de porta de madeira procedural 3D iluminada conforme a atmosfera de destino ou um carrossel ilustrado com barra de progresso de carregamento de assets e dicas de jogo.
- **Texturas procedurais com relevo 3D (`proceduralTextures.ts`)**: gera texturas de cor, altura (`bump`) e mapas normais em espaço tangente via kernel de Sobel (`stone`, `cobble`, `wood`, `grass`, `cliff`, `water`, `lava` + mapa emissivo, `snow`, `sand`, `tableWood`, `chessStone`, `ember`), destacando o relevo sob luz direcional.
- **Colisões configuráveis pelo Mestre**:
  - **Ver colisões** exibe áreas bloqueadas de casas e objetos 3D como volumes translúcidos (apenas para o Mestre).
  - **Apagar colisão** ativa uma borracha para remover colisões de casas pintadas.
  - Em objetos 3D selecionados, **Área de colisão X/Z** ajusta largura e profundidade independentemente da escala visual, respeitando a rotação.
- **ID curto visível (`#XXXX`)** em cada item, personagem, monstro e portal, com cópia rápida e filtragem por cenário ativo.

### 5.2 Céu, Iluminação, Clima e Interiores 3D
O Mestre pode alternar a atmosfera 3D de cada cenário em tempo real (`skyEnvironments.ts`), entre **8 ambientes externos** e **3 interiores modulares**:
- **☀️ Ensolarado (`sunny`)**: céu azul, sol com halo, luz solar intensa e fauna diurna (borboletas e pássaros).
- **🌅 Pôr do Sol (`sunset`)**: entardecer alaranjado com sol baixo e luz quente.
- **🌌 Estrelado (`starry`)**: céu noturno com estrelas cintilantes, luar suave e vagalumes próximos às árvores.
- **🕯️ Sinistro (`sinister`)**: lua de sangue, névoa roxa espessa, luz bruxuleante e esporos flutuantes.
- **🌫️ Névoa (`fog`)**: neblina densa acinzentada e luz difusa.
- **❄️ Neve (`snow`)**: clima invernal com flocos de neve 3D caindo continuamente.
- **🌋 Vulcão (`volcano`)**: vulcão ativo no horizonte com pluma de fogo, cinzas e brasas incandescentes.
- **🌀 Furacão (`hurricane`)**: muralha giratória de tempestade no olho do furacão com ventos fortes.
- **🏠 Casa / Taverna (`interior-wood`)**: ambiente interno modular com paredes e acabamento em madeira.
- **🖼️ Mansão (`interior-mansion`)**: interior escuro com materiais nobres.
- **🏰 Castelo (`interior-castle`)**: interior medieval construído em pedra.

### 5.3 Câmeras, Modo Game e Interação no Tabuleiro
- **Modos de câmera**: **Topo**, **3D** e **Ombro / Modo Game** (3ª pessoa acompanhando o personagem; segurar o botão direito olha ao redor e, ao andar, a câmera retorna).
- **Interação por proximidade (`InteractPrompt.tsx`)**: ao aproximar-se de NPCs, portas/portais, camas, assentos ou itens no chão, um prompt discreto exibe o alvo e a ação contextual (`[Enter]` Falar / Entrar / Deitar / Levantar / Pegar; `[G]` ação secundária, como Beber enquanto sentado).
- **Seleção em Área e Camadas (Mestre)**: filtro de camada (`all`, `characters`, `props`), destaque emissivo exclusivo para o Mestre e seleção retangular múltipla para mover com `WASD`, girar em grupo (`Q`/`E`), copiar/colar (`Ctrl+C`/`Ctrl+V`) ou remover (`Delete`).

### 5.4 Personagens Modulares, Auto-Rigging e Animações 3D
- **Personagens Modulares Quaternius (`modularCharacter.ts` + `ModularCustomizerModal.tsx`)**: suporte a 6 bases de raça/gênero (`human_male`, `human_female`, `elf_male`, `elf_female`, `orc_male`, `orc_female`), tom de pele, cabelos, trajes (`ranger`, `peasant`), armas/escudos/tochas nas mãos direita e esquerda e bibliotecas de animação UAL1/UAL2 (`ual1_standard.glb`, `ual2_standard.glb`).
- **Auto-Rig Humanoide (`autoRig.ts` + `RigMapperModal.tsx`)**: aplica um esqueleto de 24 ossos com separação anatômica em modelos estáticos (`.STL`, `.OBJ`, `.GLB` sem rig), com estimativa automática de pontos ou ajuste manual de landmarks (queixo, peito, virilha, ombros, cotovelos, punhos, mãos, dedos, joelhos, tornozelos e pontas dos pés), animando estados de *idle*, caminhada, corrida, alerta, conversa, ataque, dano e morte.
- **Animador de Esqueleto Nativo (`nativeSkeletonAnimator.ts`)**: anima proceduralmente modelos `.GLB` que já possuem skinning/esqueleto mas não trazem clipes de animação embutidos — compatível com nomenclaturas **Mixamo, Unreal/UE, AccuRIG, VRM, Blender, Skyrim XPMSSE** e mapeamento automático por topologia 3D para ossos genéricos do **UniRig**.
- **Auditoria de Rig (`/rig-audit`)**: página interna para validar orientação frontal (`autoYawDeg`), dimensões e landmarks de modelos do catálogo 3D.

### 5.5 Combate por Turnos, Fichas e Dados Físicos 3D
- **Combate por turnos cinematográfico (`CombatOverlay.tsx` + `combat-rules.ts`)**:
  - Timeline vertical de turnos com retratos 3D capturados em tempo real (`portraitSnapshot.ts`), controle de câmera cinematográfica e modo de treino (`combat:start_training`, ex. contra Boneco de Treino).
  - Rolagem de iniciativa individual, apenas monstros ou todos os combatentes (`combat:roll`, `combat:roll_monsters`, `combat:roll_all`).
  - Controle automático de deslocamento por turno a partir do campo *Deslocamento* da ficha (`combatSpeedCells`, convertendo casas, pés ou metros) e alcance de ataque corpo a corpo/distância (`attackRangeCells`).
  - Fluxo completo de ataque: declarar ataque -> mirar/selecionar alvo -> rolar acerto (`d20` contra CA) -> rolar dano -> atualização de PV e **testes de resistência contra a morte** (`combat:death_save`).
- **Fichas completas e fórmulas de dados (`NdX+M`)**: suporta rolagens múltiplas como `3d10`, `2d6+4`, `1d20+5`. O backend gera cada dado individualmente (`rolls[]`), o tabuleiro 3D lança todos os dados físicos correspondentes e o `DiceRollToast` exibe os resultados.
- **Ataques visuais no 3D**: linha de mira, projétil/raio energético, explosão com onda de choque e som sintetizado sincronizados para toda a mesa.

### 5.6 Inventário 3D & Itens no Mapa
- **Bolsa 3D (`InventoryModal.tsx`)**: aberta pelo atalho **`I`** ou pelo HUD/combate, exibe os itens com pré-visualização 3D (`ModelPreview3D`), categorias (`weapons`, `armor`, `potions`, `misc`), moedas e estatísticas.
- Permite **equipar armas/escudos/armaduras** (atualizando visualmente personagens modulares), **usar poções** (PV/PM), **entregar itens a aliados** próximos e **pegar ou soltar itens no tabuleiro** (`item:pickup` / `item:drop`).

### 5.7 IA Autônoma de NPCs, Diálogos e Voz TTS
- **Autonomia no servidor (`npc-ai.controller.ts`)**: personagens com `aiControlled: true` agem de forma independente no backend (passeiam, observam jogadores, conversam entre si, descansam em camas, seguem/são recrutados por jogadores, viajam por portais se `aiUsePortals` estiver ativo, reagem a ataques chamando aliados do mesmo grupo e atuam automaticamente em seus turnos de combate).
- **Motor de Diálogo Híbrido (`npc-dialogue.service.ts`, `npc-nlp.ts`, `npc-rag.ts`)**:
  - Modos configuráveis por `NPC_AI_MODE`: `hybrid` (padrão), `nlp` (100% local, 0 ms) ou `llm`.
  - **Classificador NLP em português (`npc-nlp.ts`)**: interpreta comandos diretos em tempo real (ex.: ordenar guardas a atacar, prender, soltar ou voltar aos postos) sem consumir GPU/API.
  - **RAG por personagem (`npc-rag.ts`)**: quando `NPC_RAG=true`, divide história, contexto do mapa e memórias em trechos e usa embeddings locais do Ollama (`nomic-embed-text`) com cache por hash para enviar apenas os trechos relevantes ao modelo.
  - **Cadeia de provedores com fallback**: utiliza credenciais de IA do usuário, Groq padrão do servidor (`DEFAULT_GROQ_API_KEY`), Ollama local (`OLLAMA_BASE_URL`) e, em caso de indisponibilidade, recorre às falas temáticas de `npc-personality.ts`.
- **Voz dos NPCs (`gemini-tts.ts` + `tts/server.py` + `npcTts.ts`)**:
  - Endpoint `GET /api/tts` sintetiza falas usando **Gemini TTS** (`gemini-3.8-flash-tts`, convertendo PCM 24 kHz para WAV, com cache em disco em `uploads/tts-cache`, limite diário configurável e disjuntor automático em caso de erro de cota 429).
  - Como reserva automática (ou quando não há `GEMINI_API_KEY`), utiliza o microserviço local **Edge TTS** (`tts:5050`, com cache LRU em memória).
  - O frontend reproduz ainda amostras de vozes SFX (`/sfx/voices/goblin|human|monster|undead`) para grunhidos e reações rápidas.

### 5.8 Importação 3D, Google Drive & Otimização de Memória
- **Upload em chunks (`POST /api/assets/chunk`)**: arquivos grandes (`.GLB`, `.OBJ`, `.STL`) são enviados em blocos de 3 MB, contornando limites de proxy como Cloudflare (100 MB/requisição).
- **Catálogo do Google Drive (`google-drive.ts`)**: percorre recursivamente pastas públicas do Google Drive, lista os modelos e copia para o storage apenas o escolhido; também lê arquivos JSON auxiliares de rig (`GET /api/assets/drive-json/:id`).
- **Detecção automática de formato** pelos bytes iniciais e suporte a **Draco** + **Meshopt** + ajuste de rotação em X/Y/Z na importação.
- **Otimização de RAM/VRAM (`modelNormalizer.ts`)**:
  - Deduplicação de downloads e parses simultâneos (`inFlightModelLoads` / `inFlightModelParses`).
  - Redução automática de texturas maiores que `1024×1024` (`downscaleOversizedTextures`), economizando até 75–90% de memória GPU.
  - Liberação do `ArrayBuffer` bruto após o parse e descarte completo de texturas ao limpar o cache.
- **Scripts de catálogo (`scripts/`)**: `generate-catalog-lods.sh` gera versões `medium` (50%) e `low` (20%) com compressão Draco via `@gltf-transform/cli`, e `generate-catalog-versions.mjs` atualiza hashes de versão para invalidação de cache.

### 5.9 Assistente de IA Integrado
- Painel lateral (`AIAssistantDialog.tsx`) com suporte a **Google Gemini, OpenAI, Anthropic, Groq, OpenRouter, Kafox** e endpoints **OpenAI-compatible** (incluindo fallback local com **Ollama**).
- Chaves de API são criptografadas no backend (`AES-256-GCM`) usando `AI_CREDENTIAL_ENCRYPTION_KEY` e nunca retornam em texto puro para a interface.
- Suporte multimodal (anexo ou `Ctrl+V` de imagens de referência comprimidas no navegador).
- Permite gerar/editar planos de mapas com pré-visualização (`AiScenarioPreview.tsx`), duplicar objetos existentes, criar/atualizar fichas de personagem e desfazer alterações.

---

## 6. Atalhos de Teclado e Controles

| Atalho / Controle | Ação | Disponibilidade |
| :--- | :--- | :--- |
| **`W A S D`** / **Setas** | Mover miniatura / objeto selecionado (ou navegar câmera no Modo Game) | Todos |
| **`Enter`** | Interagir com alvo próximo (falar com NPC, entrar em porta, deitar/sentar, pegar item) | Todos |
| **`G`** | Ação contextual secundária quando disponível (ex.: beber enquanto sentado) | Todos |
| **`I`** | Abrir / fechar a Bolsa 3D (Inventário) | Todos |
| **`F`** | Abrir / fechar a ficha do personagem (selecionado ou próprio herói) | Todos |
| **`Q` / `E`** (ou **`R`**) | Girar 90° (esquerda / direita) — gira grupo inteiro em seleção múltipla | Todos |
| **`Espaço`** | Pegar / soltar miniatura | Todos |
| **`M`** | Ativar / desativar régua de distância | Todos |
| **`H`** | Ocultar / mostrar painel inferior (HUD) | Todos |
| **`Esc`** | Cancelar ordem/mira ativa ou fechar sobreposições | Todos |
| **`Ctrl+C` / `Ctrl+V`** | Copiar e colar miniatura, portal ou grupo selecionado | Mestre |
| **`Ctrl+Z` / `Ctrl+Y`** (ou `Ctrl+Shift+Z`) | Desfazer / refazer alterações do mapa | Mestre |
| **`Delete`** / **`Backspace`** | Remover item, portal ou grupo selecionado | Mestre |
| **Botão Direito + Arrastar** | Girar câmera 3D / olhar ao redor no Modo Game | Todos |
| **Scroll do Mouse** | Aproximar / afastar zoom | Todos |

---

## 7. API REST e Eventos WebSocket

### 7.1 Endpoints REST do Backend (`/api/...`)

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Cria conta de usuário |
| `POST` | `/api/auth/login` | Autentica e retorna token JWT |
| `GET` | `/api/rooms` | Lista salas cadastradas |
| `POST` | `/api/rooms` | Cria nova sala |
| `GET` | `/api/rooms/:id` | Retorna estado persistido de uma sala |
| `GET` | `/api/tts` | Sintetiza voz de NPC (Gemini TTS com fallback automático para Edge TTS) |
| `GET` | `/api/tts/status` | Retorna status de disponibilidade, provedor ativo e cota do serviço TTS |
| `POST` | `/api/assets` | Upload direto de modelo 3D ou imagem |
| `POST` | `/api/assets/chunk` | Upload fatiado em chunks (3 MB) para arquivos grandes |
| `POST` | `/api/assets/from-url` | Baixa e salva modelo 3D a partir de URL remota |
| `POST` | `/api/assets/drive-folder` | Lista modelos de uma pasta pública do Google Drive e suas subpastas |
| `GET` | `/api/assets/drive-json/:id` | Lê metadados/rig JSON associado a um arquivo do Google Drive |
| `GET` | `/api/assets/:key` | Serve arquivo 3D/imagem salvo |
| `GET` | `/api/assets/proxy?url=...` | Proxy seguro para assets externos |
| `GET` | `/api/ai/settings` | Lista provedores de IA configurados do usuário |
| `PUT` | `/api/ai/settings` | Salva/atualiza chave (criptografada), modelo e URL base |
| `DELETE` | `/api/ai/settings/:provider` | Remove credencial de um provedor |
| `POST` | `/api/ai/chat` | Envia prompt + contexto da mesa (+ imagem opcional) para a IA |

### 7.2 Endpoints do Microserviço Edge TTS (`tts:5050`)

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/tts?text=...&voice=...&rate=+0%&pitch=+0Hz` | Gera áudio `audio/mpeg` com voz Microsoft Edge Neural e cache LRU |
| `GET` | `/health` | Verificação de saúde (`{"ok": true}`) |

### 7.3 Principais Eventos WebSocket (`/ws?room=CODIGO`)
- **Sessão & Autenticação**: `user:join`, `ai:auth`, `room:state`
- **Mapa & Cenas**: `tile:set`, `tile:batch` (`tile:batch_set`), `tile:clear_all`, `map:preset` (`map:restore` / `room:preset`), `scene:create` (`scene:add`), `scene:update`, `scene:delete`, `scene:switch`
- **Miniaturas, Fichas & Inventário**: `mini:create` (`mini:add`), `mini:move`, `mini:update`, `mini:delete`, `mini:sheet`, `item:pickup`, `item:drop`
- **Marcadores & Portais**: `annotation:create`, `annotation:update`, `annotation:delete`
- **NPCs com IA**: `npc:interact`, `npc:talk` (respostas via `npc:speech` e movimentos via `mini:moved`)
- **Combate por Turnos & Dados**: `dice:roll`, `attack:trigger`, `combat:start`, `combat:start_training`, `combat:roll`, `combat:roll_monsters`, `combat:roll_all`, `combat:next_turn`, `combat:prev_turn`, `combat:set_turn`, `combat:declare_attack`, `combat:roll_hit`, `combat:roll_damage`, `combat:death_save`, `combat:cancel_attack`, `combat:end`
- **Régua, Música & WebRTC**: `ruler:update`, `music:control`, `webrtc:signal`, `webrtc:state`

---

## 8. Modelo de Dados (Prisma / PostgreSQL)

Definido em [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma):
- **`User` (`users`)**: conta de autenticação (`id`, `email`, `name`, `password`), relação com salas, fichas e credenciais de IA.
- **`Room` (`rooms`)**: estado completo da mesa (`roomId`, `title`, `presetName`, `cols`, `rows`, `tiles`, `miniatures`, `annotations`, `scenes`, `activeSceneId`, `rulers`, `music`, `recentRolls`, `combat`, `masterId`).
- **`Character` (`characters`)**: fichas salvas (`name`, `system`, `data` em JSON, `userId`).
- **`AiProviderCredential` (`ai_provider_credentials`)**: chave criptografada (`encryptedApiKey`), `provider`, `model`, `baseUrl` por usuário.
- **`Asset` (`assets`)**: metadados de arquivos 3D/imagem enviados (`name`, `format`, `contentType`, `url`, `size`).

---

## 9. Instalação, Configuração e Execução

### 9.1 Arquivos de Variáveis de Ambiente

O projeto separa as variáveis em **três arquivos `.env`** (cada um com seu modelo `.env.example`):

1. **Raiz (`.env` ← `.env.example`)** — usado pelo `docker-compose.yml`:
   - Credenciais/portas de banco e serviços (`POSTGRES_*`, `REDIS_PORT`, `BACKEND_PORT`, `FRONTEND_PORT`, `GATEWAY_PORT`, `TTS_PORT`).
   - Endereços internos da rede Docker (`DOCKER_DATABASE_URL`, `DOCKER_REDIS_HOST`, `DOCKER_OLLAMA_BASE_URL`, `DOCKER_TTS_URL`).
   - Ajustes do Edge TTS (`TTS_CACHE_MAX`, `TTS_DEFAULT_VOICE`), túnel (`TUNNEL_TARGET_URL`) e sub-rede fixa (`DOCKER_SUBNET=10.200.0.0/24`).
2. **Backend (`backend/.env` ← `backend/.env.example`)**:
   - Servidor e uploads: `HOST`, `PORT`, `NODE_ENV`, `ALLOWED_ORIGINS`, `BODY_LIMIT_MB`, `STORAGE_DRIVER`, `UPLOAD_DIR`.
   - Banco/Cache para execução local: `DATABASE_URL`, `REDIS_HOST`, `REDIS_PORT`.
   - **Segurança (obrigatório)**: `JWT_SECRET`, `JWT_EXPIRES_IN`, `AI_CREDENTIAL_ENCRYPTION_KEY` (gere chaves separadas com `openssl rand -hex 32`).
   - **IA dos NPCs e Ollama**: `NPC_AI_MODE` (`hybrid` | `nlp` | `llm`), `NPC_RAG`, `OLLAMA_ENABLED`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_EMBED_MODEL`, `OLLAMA_NUM_GPU`, `OLLAMA_NUM_CTX`, `OLLAMA_KEEP_ALIVE`, além de `DEFAULT_GROQ_API_KEY` / `DEFAULT_GROQ_MODEL` (opcional).
   - **Voz dos NPCs (TTS)**: `TTS_URL`, `GEMINI_API_KEY`, `GEMINI_TTS_MODEL`, `GEMINI_TTS_SCOPE`, `GEMINI_TTS_DAILY_LIMIT`, `GEMINI_TTS_CACHE_DIR`.
3. **Frontend (`frontend/.env` ← `frontend/.env.example`)**:
   - Conexão com backend: `NEXT_PUBLIC_BACKEND_URL`, `NEXT_PUBLIC_WS_URL` (opcional), `NEXT_PUBLIC_GATEWAY_PORT`.
   - WebRTC opcional: `NEXT_PUBLIC_WEBRTC_ICE_SERVERS`, `NEXT_PUBLIC_WEBRTC_TURN_URL`, `NEXT_PUBLIC_WEBRTC_TURN_USERNAME`, `NEXT_PUBLIC_WEBRTC_TURN_CREDENTIAL`.
   - Firebase opcional: `NEXT_PUBLIC_FIREBASE_*` (se omitido, usa `frontend/firebase-applet-config.json`).

### 9.2 Comandos Principais (Docker Compose)

```bash
# Copiar modelos de ambiente na primeira configuração
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# Subir toda a stack (Postgres, Redis, Backend, Frontend, Gateway, TTS, Ollama Proxy e Tunnel)
docker compose up -d --build

# Aplicar schema do Prisma (quando houver alteração em backend/prisma/schema.prisma)
docker compose exec backend npx prisma db push

# Reiniciar apenas o backend após alterações no servidor ou backend/.env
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
- **Serviço Edge TTS (healthcheck)**: `http://localhost:5050/health`
- **Auditoria de Auto-Rig (dev)**: `http://localhost:3000/rig-audit`

---

## 10. Recomendações para Produção e Escala

1. **CORS e Segredos**: em produção, substitua `ALLOWED_ORIGINS=*` pelas origens reais da aplicação e mantenha `JWT_SECRET` e `AI_CREDENTIAL_ENCRYPTION_KEY` fortes e constantes entre reinicializações.
2. **Armazenamento externo de modelos 3D**: migrar os uploads `.GLB` do disco local para **Cloudflare R2** (custo zero de banda de saída) ou S3 + CDN para evitar alto custo de tráfego quando muitos jogadores entrarem juntos.
3. **Otimização de arquivos `.GLB` e LODs**: usar `scripts/generate-catalog-lods.sh` ou `gltf-transform optimize` (Draco + WebP) para reduzir modelos pesados (50–80 MB) para ~4–10 MB.
4. **Voz/Vídeo (WebRTC)**: configurar um servidor TURN (`NEXT_PUBLIC_WEBRTC_TURN_*`) para redes corporativas/NAT estrito e, para salas grandes (8+ pessoas), migrar de P2P mesh para um SFU dedicado (ex.: **LiveKit**).
5. **Dimensionamento mínimo recomendado**:
   - **Até ~20 jogadores**: 2 vCPU · 4 GB RAM · 40 GB SSD (sem Ollama local; com Ollama em GPU, dimensionar VRAM conforme o modelo).
   - **50–150 jogadores**: 4 vCPU · 8 GB RAM · 80 GB SSD + Cloudflare R2 para assets.
