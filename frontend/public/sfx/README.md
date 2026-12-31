# Sons Reais de Ambiente e Ações (Pixabay / CC0)

O jogo já toca efeitos espaciais 3D embutidos (fogueira/brasa, passarinhos, rio, vento, picareta na pedra, espadadas, arco e forja), **e substitui automaticamente qualquer camada por gravações reais** (`.mp3`, `.ogg`, `.wav` ou `.m4a`) que você colocar nestas pastas!

## Como instalar seus sons favoritos do Pixabay em 1 minuto

1. Baixe os `.mp3` gratuitos (Pixabay License / CC0):
   - Natureza / Floresta / Passarinhos: https://pixabay.com/pt/sound-effects/search/natureza/
   - Fogueira / Brasa estalando: https://pixabay.com/pt/sound-effects/search/fogueira/
   - Rio / Riacho / Água: https://pixabay.com/pt/sound-effects/search/rio/
   - Noite / Grilos / Coruja: https://pixabay.com/pt/sound-effects/search/grilos/
   - Chuva / Tempestade: https://pixabay.com/pt/sound-effects/search/chuva/
   - Picareta / Pedra / Mineração: https://pixabay.com/pt/sound-effects/search/pickaxe/
   - Espada / Combate: https://pixabay.com/pt/sound-effects/search/sword/
   - Arco e Flecha: https://pixabay.com/pt/sound-effects/search/bow%20arrow/
   - Bigorna / Forja: https://pixabay.com/pt/sound-effects/search/anvil/

2. Salve os arquivos nas pastas abaixo (pode usar nomes em português ou inglês, e até numerar variações como `passaro-1.mp3`, `passaro-2.mp3`, `pedra-1.mp3`, `pedra-2.mp3`):

### `public/sfx/ambient/` (Loops e natureza espacial 3D)
| Arquivo sugerido | Onde toca |
|---|---|
| `natureza.mp3` (ou `forest-day.mp3`) | Ambiente diurno de floresta / campo |
| `fogueira.mp3` (ou `campfire.mp3`) | Brasa e lenha estalando em 3D perto de fogueiras/lareiras |
| `rio.mp3` (ou `river.mp3`) | Água correndo em 3D perto do rio, píer e mar |
| `noite.mp3` (ou `night-crickets.mp3`) | Grilos e ambiente noturno |
| `chuva.mp3` (ou `rain-storm.mp3`) | Chuva no ambiente de tempestade |
| `passaro-1.mp3`, `passaro-2.mp3`... (ou `bird-1.mp3`) | Cantos avulsos saindo das aves voando no céu |

### `public/sfx/actions/` (Ações e combate espacial 3D)
| Arquivo sugerido | Onde toca |
|---|---|
| `picareta-1.mp3` / `pedra-1.mp3` (`mining-hit.mp3`) | Golpe de picareta na pedra |
| `rocha-quebrando.mp3` (`mining-break.mp3`) | Veio de minério quebrando |
| `espada-corte.mp3` (`sword-swing.mp3`) | Balanço da lâmina no ar |
| `espada-golpe.mp3` (`sword-hit.mp3`) | Impacto da espada no inimigo |
| `machado.mp3` (`axe-hit.mp3`) | Golpe pesado de machado/martelo |
| `madeira.mp3` (`wood-hit.mp3`) | Golpe no boneco de treino / madeira |
| `sacar-espada.mp3` (`sword-draw.mp3`) | Sacar arma da bainha (`R`) |
| `guardar-espada.mp3` (`sword-sheath.mp3`) | Guardar arma nas costas (`R`) |
| `arco-puxar.mp3` (`bow-draw.mp3`) | Puxar a corda do arco |
| `arco-disparo.mp3` (`bow-release.mp3`) | Soltar flecha do arco |
| `flecha.mp3` (`arrow-hit.mp3`) | Flecha acertando alvo |
| `splash.mp3` (`water-splash.mp3`) | Peixe fugindo / boia e fisgada na pesca |
| `bigorna.mp3` (`anvil-forge.mp3`) | Forjar armadura / curtir couro |
| `chiado.mp3` (`roast-sizzle.mp3`) | Colocar carne/peixe para assar |
| `moedas.mp3` (`coins.mp3`) | Comprar, vender ou pegar ouro |

3. Rode `npm run sync-sfx` dentro de `frontend/` (ou apenas reinicie o `npm run dev` / `npm run build`, que já atualiza `manifest.json` automaticamente!).
