# 🎲 RPG Ação v2 (SpireTable 3D)

Plataforma de **Virtual Tabletop (VTT) 3D em tempo real** com arquitetura separada entre **Frontend**, **Backend** e microserviços de apoio (Gateway Nginx, Edge TTS, ponte para Ollama e Cloudflare Tunnel), aplicando princípios de **SOLID**, **Clean Code** e componentização.

> 📘 Para a referência técnica completa (arquitetura, endpoints REST, eventos WebSocket, atalhos, IA de NPCs, combate, auto-rigging e produção), consulte [`docs/DOCUMENTACAO.md`](docs/DOCUMENTACAO.md).

---

## ✨ Principais Recursos

- **Tabuleiro 3D Multi-Cenários**: cenas simultâneas isoladas, presets de mundo demonstrativo, texturas procedurais PBR com *normal maps*, transições de porta 3D e 11 atmosferas (8 climas externos + 3 interiores modulares).
- **Personagens Modulares & Auto-Rigging**: customização de personagens Quaternius (raças, cabelos, roupas, armas e animações UAL1/UAL2), auto-rig humanoide de 24 ossos para modelos sem esqueleto e animador procedural para esqueletos nativos (UniRig, Mixamo, UE, Blender).
- **Combate por Turnos & Dados 3D**: iniciativa sincronizada, controle de deslocamento/alcance por grade, acerto/dano, testes de morte, câmera cinematográfica, fichas completas e dados físicos 3D.
- **Modo Aventura & Sobrevivência**: pesca animada com minigame, caça e coleta de couro/carne, cozinha, fome, sede, energia e descanso, mineração, frutas comestíveis, mercado com persuasão, couro curtido, fabricação de armaduras, ouro e habilidades salvas no personagem.
- **Inventário 3D**: prompts de interação por proximidade (`Enter` / `G`) e Bolsa 3D (`I`) para equipar itens, beber poções e pegar/soltar/entregar itens no mapa.
- **NPCs Autônomos com IA & Voz (TTS)**: movimentação, conversas e reação a combate no servidor, modo híbrido NLP/LLM + RAG com Ollama local e voz via Gemini TTS com fallback automático para Edge TTS.
- **Assistente de IA Multimodal**: geração/edição de mapas e fichas com pré-visualização, suporte a imagens e chaves de API criptografadas (`AES-256-GCM`).
- **Áudio & Comunicação**: trilha sonora sincronizada via YouTube e voz/vídeo WebRTC P2P.

---

## 🏗️ Estrutura do Projeto

```text
rpg-action-v2/
├── docker-compose.yml          # Orquestração (Postgres, Redis, Backend, Frontend, Gateway, TTS, Ollama Proxy, Tunnel)
├── .env.example                # Variáveis do Docker Compose (raiz)
├── docs/
│   └── DOCUMENTACAO.md         # Documentação técnica detalhada
├── nginx/
│   ├── nginx.conf              # Gateway unificado (:8080 -> Frontend + /api + /ws + /uploads)
│   └── ollama-proxy.conf       # Ponte local 127.0.0.1:11434 -> :11435 para o Ollama do host
├── tts/
│   ├── Dockerfile              # Serviço Python Edge TTS (:5050)
│   └── server.py
├── scripts/                    # Scripts de LOD (Draco) e versionamento de catálogo 3D
├── tools/                      # Pipelines auxiliares de Blender, UniRig e Trellis2
│
├── backend/                    # ⚙️ NestJS + Fastify + Prisma (PostgreSQL) + WebSockets
│   ├── .env.example            # Variáveis do backend (DB, JWT, IA, Ollama, TTS)
│   ├── prisma/schema.prisma    # Modelagem relacional no PostgreSQL
│   └── src/
│       ├── core/contracts/     # Interfaces de Domínio (DIP)
│       ├── infra/              # Prisma e Local Storage
│       └── modules/
│           ├── auth/           # Autenticação JWT
│           ├── ai/             # Credenciais criptografadas + provedores de IA / Ollama
│           └── rooms/          # Salas, Assets/Drive, Combate, WebSocket Gateway e npc-ai/
│
└── frontend/                   # 🎨 Next.js 15 (App Router) + React 19 + Three.js + Tailwind
    ├── .env.example            # Variáveis do frontend (Backend/WS URL, WebRTC, Firebase)
    └── src/
        ├── app/                # App Router (page.tsx, layout.tsx, rig-audit/)
        ├── components/         # TabletopViewport, TabletopHUD, CombatOverlay, InventoryModal, etc.
        ├── engine/             # Three.js: ModelNormalizer, ModularCharacter, AutoRig, Sky, Textures, Dice3D, WebRTC
        ├── services/           # Cliente de IA e sincronização opcional Firestore
        ├── utils/              # Catálogo 3D, MapPresets, Combate, Colisões, TTS, Templates de Ficha
        └── types/              # Tipagens compartilhadas do VTT (vtt.ts)
```

---

## ⚙️ Configuração de Ambiente (`.env`)

Antes de iniciar pela primeira vez, copie os três arquivos de exemplo e preencha os segredos obrigatórios:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Em `backend/.env`, configure obrigatoriamente `JWT_SECRET` e `AI_CREDENTIAL_ENCRYPTION_KEY` (gere valores aleatórios separados com `openssl rand -hex 32` e nunca envie ao Git):

- **`JWT_SECRET`**: segredo forte usado para assinar os tokens JWT das contas.
- **`AI_CREDENTIAL_ENCRYPTION_KEY`**: chave hexadecimal de 32 bytes (64 caracteres) usada para criptografar as chaves dos provedores de IA. Mantenha o mesmo valor entre reinicializações; se for alterada ou perdida, as chaves armazenadas não poderão ser descriptografadas.

Configurações opcionais disponíveis em `backend/.env` e `frontend/.env`:
- **NPC AI & Ollama**: `NPC_AI_MODE` (`hybrid` | `nlp` | `llm`), `NPC_RAG`, `OLLAMA_*` e `DEFAULT_GROQ_API_KEY`.
- **Voz dos NPCs (TTS)**: `GEMINI_API_KEY` (Gemini TTS com cache em disco) e `TTS_URL` (Edge TTS reserva).
- **WebRTC / Firebase (Frontend)**: servidores STUN/TURN (`NEXT_PUBLIC_WEBRTC_*`) e credenciais Firebase (`NEXT_PUBLIC_FIREBASE_*`).

---

## 🚀 Como Executar com Docker (Recomendado)

Na raiz do projeto:

```bash
docker compose up -d --build
```

Para aplicar o schema do banco em instalações novas ou após atualizações do Prisma:

```bash
docker compose exec backend npx prisma db push
```

### 🌐 Endereços dos Serviços (portas padrão)
- **Gateway Unificado (Nginx):** [http://localhost:8080](http://localhost:8080) *(Frontend + `/api` + `/ws`)*
- **Frontend SpireTable 3D (Next.js):** [http://localhost:3000](http://localhost:3000)
- **Backend API (NestJS + Fastify):** [http://localhost:3001/api](http://localhost:3001/api)
- **WebSocket Server:** `ws://localhost:3001/ws`
- **Serviço Edge TTS:** [http://localhost:5050/health](http://localhost:5050/health)
- **PostgreSQL:** `localhost:15432` (`rpg_user` / `rpg_secret` / `rpg_action_db`)
- **Redis:** `localhost:16379`
- **Cloudflare Tunnel (URL pública):** `docker compose logs tunnel | grep trycloudflare`

---

## 💻 Como Executar sem Docker (Terminal Local)

1. **Subir os bancos (e opcionalmente o serviço de voz) com Docker:**
   ```bash
   docker compose up postgres redis tts -d
   ```

2. **Iniciar o Backend:**
   ```bash
   cd backend
   npm install
   npx prisma db push
   npx prisma generate
   npm run start:dev
   ```

3. **Iniciar o Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

---

## 🤖 Assistente de IA e Colisões do Mestre

- **Assistente de IA**: disponível no botão **IA** da mesa. Crie uma conta no painel e configure uma chave de OpenAI, Gemini, Anthropic, Groq, OpenRouter, Kafox ou endpoint OpenAI-compatible (as chaves ficam criptografadas no backend e nunca são devolvidas à interface). O assistente envia apenas o contexto visível da sala, sem expor anotações exclusivas do Mestre nem fichas ocultas.
- **Colisões do Mestre**: na aba **Mapa**, **Ver colisões** mostra as áreas bloqueadas de casas e objetos 3D como volumes translúcidos (apenas para o Mestre). **Apagar colisão** remove a colisão da casa pintada, e em objetos 3D selecionados os controles **Área de colisão X/Z** ajustam largura e profundidade independentemente do tamanho visual, considerando a rotação.
