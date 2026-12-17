# 🎲 RPG Ação (SpireTable 3D) — Arquitetura Separada

Projeto reorganizado com separação clara de responsabilidades entre **Frontend** e **Backend**, aplicando os princípios **SOLID**, **Clean Code** e **Componetização**, mantendo **100% das funcionalidades do SpireTable 3D**.

---

## 🏗️ Estrutura do Projeto

```text
rpg-action-v2/
├── docker-compose.yml          # Orquestração completa (PostgreSQL, Redis, Backend, Frontend)
├── README.md
│
├── backend/                    # ⚙️ NestJS + Fastify + Prisma (PostgreSQL) + WebSockets
│   ├── Dockerfile
│   ├── prisma/
│   │   └── schema.prisma       # Modelagem relacional no PostgreSQL
│   ├── src/
│   │   ├── core/contracts/     # Interfaces de Domínio e Inversão de Dependência (DIP)
│   │   ├── infra/              # Implementações concretas (Prisma e Local/S3 Storage)
│   │   └── modules/
│   │       ├── auth/           # Autenticação JWT (SRP)
│   │       └── rooms/          # Salas: Use Cases e WebSocket Gateway (tempo real do VTT)
│   └── package.json
│
├── frontend/                   # 🎨 Next.js 15 (App Router) + React 19 + Three.js + Tailwind
    ├── Dockerfile
    ├── src/
    │   ├── app/                # App Router (layout.tsx e page.tsx)
    │   ├── components/         # EntryLobby, TabletopViewport 3D, TabletopHUD, etc.
    │   ├── engine/             # 3D Dice Roller, Procedural Models, Audio Synth
    │   ├── utils/              # Map Presets, History, Youtube Music, Backend URL
    │   └── types/              # Tipagens completas do VTT (vtt.ts)
    └── package.json

└── character-creator/          # 🧝 Aplicação separada para criar e exportar personagens GLB
    ├── blender/                # Validação e exportação automatizada pelo Blender
    ├── src/                    # Editor React + Three.js
    └── README.md               # Fluxo Blender → GLB → navegador
```

---

## 🚀 Como Executar com Docker (Recomendado)

Na raiz do projeto, execute um único comando:

```bash
docker compose up --build
```

*(Ou com `docker compose up -d` para rodar em segundo plano)*

### 🌐 Endereços dos Serviços:
- **Frontend SpireTable 3D (Next.js):** [http://localhost:3000](http://localhost:3000)
- **Backend API (NestJS + Fastify):** [http://localhost:3001/api](http://localhost:3001/api)
- **WebSocket Server:** `ws://localhost:3001/ws`
- **PostgreSQL:** `localhost:15432` (`rpg_user` / `rpg_secret` / `rpg_action_db`)
- **Redis:** `localhost:16379`

---

## 💻 Como Executar sem Docker (Terminal Local)

1. **Subir os bancos com Docker:**
   ```bash
   docker compose up postgres redis -d
   ```

2. **Iniciar o Backend:**
   ```bash
   cd backend
   npm install
   npx prisma generate
   npm run start:dev
   ```

3. **Iniciar o Frontend:**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

## 🧝 Criador de personagens GLB

O editor independente **Forja de Heróis** importa personagens preparados no Blender,
detecta Shape Keys, materiais, partes e animações e exporta o resultado novamente em
GLB. Ele não depende do frontend ou do backend principal.

```bash
cd character-creator
npm install
npm run dev
```

Abra [http://localhost:4173](http://localhost:4173). As instruções de preparação e o
comando de exportação do Blender estão em
[`character-creator/README.md`](character-creator/README.md).

## Assistente de IA

O assistente aparece no botão **IA** da mesa. Para usá-lo, crie uma conta no próprio
assistente e configure uma chave de OpenAI, Gemini, Anthropic ou de um serviço
compatível com a API da OpenAI. As chaves são criptografadas no backend e nunca são
devolvidas à interface.

Configure `JWT_SECRET` e `AI_CREDENTIAL_ENCRYPTION_KEY` em `backend/.env`. O Docker
Compose monta essa pasta como diretório do backend, e a aplicação carrega as variáveis
desse arquivo. Gere valores aleatórios separados com `openssl rand -hex 32` e não os
envie ao Git nem a chats/suporte.

- `JWT_SECRET`: segredo forte usado para assinar os tokens das contas.
- `AI_CREDENTIAL_ENCRYPTION_KEY`: chave hexadecimal de 32 bytes usada para criptografar
  as chaves dos provedores. Mantenha o mesmo valor entre reinicializações. Se for
  perdida ou alterada, as credenciais já armazenadas não poderão ser descriptografadas.

Para instalações existentes, aplique a alteração do schema e gere novamente o cliente
Prisma antes de iniciar o backend:

```bash
cd backend
npx prisma db push
npx prisma generate
```

O assistente envia o contexto visível da sala junto com a solicitação, sem incluir
anotações exclusivas do Mestre nem fichas ocultas para jogadores. As respostas são
geradas como texto para copiar; elas não alteram automaticamente o tabuleiro ou as
fichas.

## Colisões do Mestre

Na aba **Mapa**, **Ver colisões** mostra as áreas bloqueadas de casas e objetos 3D como
volumes translúcidos, apenas para o Mestre. **Apagar colisão** ativa uma borracha que
remove somente a colisão da casa pintada. Ao selecionar um objeto 3D, os controles
**Área de colisão X/Z** ajustam largura e profundidade independentemente do tamanho
visual; a rotação do objeto também é considerada.
