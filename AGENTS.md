---
description: Diretrizes permanentes do RPG Ação 3D — áudio 3D obrigatório para todo elemento do mundo, harmonia de HUD, performance e validação.
---

# Guia Permanente para Agentes — RPG Ação 3D (Dragonwilds + Skyrim + VTT)

Este documento resume as regras que **todo agente** deve seguir ao trabalhar neste repositório para preservar a imersão, o desempenho e a consistência do jogo.

---

## 1. Regra Obrigatória de Áudio 3D (NADA pode ficar silencioso!)

Sempre que você **criar, ajustar ou expandir** qualquer elemento do jogo — **monstros, animais/fauna, ações de personagem, armas/combate, magias, coleta/ofícios, móveis/interações, clima ou ambientes** — é **obrigatório** integrar som 3D espacial correspondente em:

- **Efeitos 3D e síntese / samples**: `frontend/src/engine/audioSynth.ts` (`audioSynth`)
- **Paisagem sonora contínua por bioma/proximidade**: `frontend/src/engine/ambientSoundscape.ts` (`ambientSoundscape`, atualizado ~3 Hz em `frontend/src/components/TabletopViewport.tsx`)
- **Gravações reais opcionais (MP3/OGG/WAV)**: `frontend/public/sfx/ambient/`, `frontend/public/sfx/actions/` e `frontend/public/sfx/voices/`, indexadas automaticamente por `frontend/scripts/sync-sfx-manifest.mjs` → `frontend/public/sfx/manifest.json` (`npm run sync-sfx`, também executado no `predev` e `prebuild`).

### Checklist de Sons Já Implementados (e que devem ser mantidos / expandidos)

| Categoria | O que deve sempre ter som | Métodos / Locais |
|---|---|---|
| **Monstros & NPCs** | Vozes/grunhidos por espécie, passos proporcionais ao porte, golpes/ataques, som de dano/morte | `playNpcVoice`, `playFootstep`, `playMeleeStrike`, `playAttackExplosion` |
| **Animais & Fauna** | Cantos espaciais de passarinhos voando (`sabia`, `chirp`, `trill`, `dove`), splash de peixes assustados/fugindo, esfolamento/coleta de caça | `playBirdSong`, `playWaterSplash`, `playKnifeCut` (`TabletopViewport.tsx`) |
| **Ambiente & Clima** | Dia (`sunny`): brisa nas folhas + pássaros; Entardecer (`sunset`): pássaros + grilos suaves; Noite (`starry`/`sinister`): **coro estéreo de grilos bem baixinho** + coruja distante; Tempestade (`hurricane`): vento forte + chuva contínua + gotas; Neve (`snow`): vento alpino; Vulcão (`volcano`): rumor grave + bolhas de lava; Interiores (`interior-*`): silêncio interno aconchegante | `ambientSoundscape.ts` (`getEnvironmentAudioProfile`, `getNightCricketsBuffer`, `playRainDrop`, `playLavaBubble`) |
| **Fogo & Água 3D** | Fogueira, lareira, braseiro e tochas com chama quente + micro-estalos contínuos de brasa (`getFireCrackleBuffer`) + estalos maiores (`playFireCrackle`) + chiado contínuo quando há comida no espeto; rio/mar/píer com ondas + riacho (`getCreekWaterBuffer`, `playWaterLap`) | `ambientSoundscape.ts`, `CampfireHUD.tsx` (`playRoastSizzle`) |
| **Ações do Herói** | Passos diferenciados por superfície (`stone`, `grass`, `wood`, `sand`, `snow`, `water`), pulo (`playJump`) + aterrissagem (`playLand` com splash se cair na água), cambalhota (`playRoll`), beber/comer (`playConsume`), sacar/guardar arma (`playWeaponSheath`) | `TabletopViewport.tsx` (`actionAnim` e `stepJump`) |
| **Combate & Armas** | Erguer/encaixar flecha (`playBowNock`), puxar corda do arco ou carregar magia (`playBowDraw`), disparo do arco (`playBowRelease`), impacto da flecha por superfície (`playArrowHit`: `flesh`, `wood`, `stone`, `armor`, `water`), golpe corpo-a-corpo por arma e alvo (`playMeleeStrike`: `sword`, `dagger`, `axe`, `hammer`, `spear`, `unarmed` × carne/armadura/boneco de madeira), magias (`playSpell`) | `TabletopViewport.tsx` (`startAim`, `bowMouseDown`, `triggerAttackVisual`, `impact`) |
| **Coleta, Ofícios & Mundo** | Picareta na pedra e desmoronamento (`playMiningHit` via callback `onImpact` de `syncMiningRock`), pesca completa (`playFishingCast` → boia `playWaterSplash` → fisgada dupla `playFishingBite` → recolher `playFishingReel`), colher frutas (`playForageRustle`), forja/bigorna (`playAnvilForge`), moedas (`playCoinChime`), portas (`playDoorOpen`), portais (`playPortalTeleport`), subir nível de Skill (`playLevelUp`) | `miningRock.ts`, `AdventureActivitiesModal.tsx`, `CampfireHUD.tsx`, `App.tsx` |

### Regras Técnicas de Calibração de Áudio (para nunca ficar mudo/baixo demais)

1. **Normalização de buffers**: qualquer buffer procedural novo (`pink`, `brown`, `fireCrackle`, `creekWater`, `nightCrickets`) deve ser normalizado para pico entre `0.72` e `0.85` antes de aplicar o ganho final.
2. **Ganhos audíveis em caixas comuns**: não usar `noiseBurst` com `bandpass` estreito (`Q > 2`) e ganho `< 0.2` (fica abaixo de `-45 dBFS`, inaudível). Ações do jogador devem ficar audíveis e táteis (`gain` típico `0.35–0.75` no bus), enquanto **grilos noturnos** permanecem propositalmente **baixinhos e relaxantes** (`cricketsBedGain ~0.13` / MP3 `~0.15`).
3. **Raio de referência (`ref`) em 3D**: usar `ref: 4.5–5.5` para ações no próprio corpo, `ref: 6–8` para impactos/boia/mineração/espada e `ref: 12–16` para aves/coruja distantes, para que sons a 3–12 casas não desapareçam na curva inversa.
4. **Suporte a gravações reais (Pixabay / CC0)**: sempre que criar um novo tipo de efeito ou ambiente, incluir a chave correspondente em `SfxManifest` (`audioSynth.ts`) e em `frontend/scripts/sync-sfx-manifest.mjs`, tentando o sample real antes do fallback sintetizado.
5. **Segurança e silenciamento**: respeitar `audioSynth.muted`, manter desbloqueio no primeiro gesto (`pointerdown`/`keydown` com `capture: true`), pausar ambiente em `document.hidden` e no lobby, e proteger chamadas com `typeof window !== 'undefined'` para rodar sem erro nos testes em Node.

---

## 2. Harmonia de Menus & HUD (um menu nunca pode quebrar outro)

- **Modais independentes** (`InventoryModal`, `SkillsModal`, `ModularCustomizerModal`, guia `?`, etc.) devem renderizar via `createPortal(..., document.body)` com `z-[260]`+, `pointer-events-auto`, `role="dialog"`, `aria-modal="true"`, fechar com `Esc` e limpar foco residual ao abrir.
- **Bloqueio de atalhos de fundo**: ouvintes globais de teclado (`WASD`, `1–8`, `I`, `V`, `R`, `Enter`, `Espaço`, `C`, `G`, `Esc` no `TabletopViewport` e `App.tsx`) devem respeitar `document.querySelector('[aria-modal="true"]')`.
- **Coordenação espacial**: usar `--hud-top-height`, `--hud-compass-bottom`, `--hud-dock-height` e `--hud-hotbar-height`. A Hotbar (`DragonwildsHotbar`) recolhe automaticamente quando o Menu (`H`), diálogo (`NpcTalkBox`), loja/forja/fogueira ou coleta abre. A cápsula de música fica na segunda linha à esquerda para manter o centro superior livre para a Bússola (`SkyrimCompass`).

---

## 3. Performance, Física e Previews

- **Corrida sem travar nem piscar**: preservar `SpatialCollisionIndex`, `StaticPropBatcher`, `castShadow = false` em personagens em movimento, `frustumCulled = false` em acessórios, e nunca chamar `setPixelRatio` nem despachar moves síncronos do React durante corrida contínua.
- **Fauna com física**: peixes fogem acelerando quando o herói anda/corre por perto respeitando água conectada e colisão; aves abatidas rebatem fisicamente em muros/obstáculos sem cair presas dentro de paredes; itens dropados de peixe/ave mantêm colisão compacta sólida.
- **Previews 100% completos**: preservar todos os 28 heróis (`/ui/heroes/*.webp`) e garantir `.webp` de preview para todos os itens do catálogo, bolsa, hotbar e loja (`getCatalogPreviewUrl` / `getInventoryItemPreviewUrl`).

---

## 4. Validação Obrigatória Antes de Concluir Mudanças

Sempre executar no frontend (e checar arquivos backend alterados) após a última edição:

```bash
cd frontend && ./node_modules/.bin/tsc --noEmit
node --test frontend/tests/*.test.mjs
cd frontend && ./node_modules/.bin/next build
```
