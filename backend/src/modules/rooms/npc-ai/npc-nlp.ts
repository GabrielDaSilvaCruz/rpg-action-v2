import { chattinessOf, isHurt, profileOf } from './npc-personality';
import type { MiniatureData, RoomScene } from './npc-ai.types';
import { limitNpcSpeech } from './npc-speech-policy';
import type { DialogueRequest, NpcActionIntent, ThinkRequest, ThinkResult } from './npc-dialogue.service';

const norm = (s: string): string =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const pick = <T>(arr: readonly T[], seed: number): T =>
  arr[Math.abs(Math.floor(seed)) % arr.length];

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Classificador NLP local em portugues (0ms, 0% GPU) para comandos direcionados a NPCs.
 */
export function classifyActionIntentNlp(text: string): NpcActionIntent | undefined {
  const t = norm(text);
  if (!t || t.length < 3) return undefined;

  // Perguntas puras / hipoteses / falar de si mesmo nao disparam ordens
  const looksLikeQuestion =
    t.endsWith('?') &&
    !/^(pode|poderia|consegue|vai|va|mande|manda|ordene|chame)\b/.test(t);
  if (looksLikeQuestion) return undefined;
  if (/^(eu vou|estou indo|vou dormir|vou descansar|preciso descansar)\b/.test(t)) {
    return undefined;
  }

  const mentionsGuards = /\b(guardas?|soldados?|homens|patrulha|subordinados?|tropa)\b/.test(t);

  // Ordens para guardas / subordinados
  if (
    mentionsGuards &&
    /\b(voltem|voltar|retornem|retornar|postos?|parem|parar|dispensad|recuem|recuar)\b/.test(t)
  ) {
    return 'order-return';
  }
  if (/\b(solte|soltar|liberte|libertar|soltem|libertem)\b.*\b(preso|prisioneir|detid|ele|ela)\b/.test(t)) {
    return 'order-release';
  }
  if (/\b(prenda|prender|prendam|capture|capturar|detenha|deter|leve.*cadeia|bota.*cadeia|jogue.*masmorra)\b/.test(t)) {
    return 'order-arrest';
  }
  if (
    (mentionsGuards || /\b(mande|manda|ordene)\b/.test(t)) &&
    /\b(ataquem|atacar|matem|matar|acabem|acabar|destruam|executem)\b/.test(t)
  ) {
    return 'order-attack';
  }
  if (
    (mentionsGuards || /\b(mande|manda|ordene)\b/.test(t)) &&
    /\b(revistem|revistar|procurem|procurar|cacem|cacar|vasculhem|vasculhar|investiguem|busquem)\b/.test(t)
  ) {
    return 'order-search';
  }
  if (
    (mentionsGuards || /\b(mande|manda|ordene)\b/.test(t)) &&
    /\b(escoltem|escoltar|protejam|proteger|acompanhem|acompanhar)\b/.test(t)
  ) {
    return 'order-escort';
  }
  if (
    (mentionsGuards || /\b(mande|manda|ordene)\b/.test(t)) &&
    /\b(vigiem|vigiar|guardem|guardar|protejam|proteger)\b.*\b(porta|portao|bau|entrada|sala|tesouro|corredor|aqui|lugar)\b/.test(t)
  ) {
    return 'order-guard';
  }

  // Parar de seguir / dispensar / expulsar
  if (/\b(pare de me seguir|para de me seguir|nao me siga|fique aqui|fica aqui|espere aqui|espera aqui|aguarde aqui)\b/.test(t)) {
    return 'stop-follow';
  }
  if (/\b(va embora|vai embora|suma|some daqui|saia daqui|sai daqui|fora daqui|deixe este lugar|se afaste|afaste-se|desapareca)\b/.test(t)) {
    return 'expel';
  }
  if (/\b(dispensado|dispensada|pode ir embora|nao preciso mais de voce|saia do grupo|deixe o grupo)\b/.test(t)) {
    return 'dismiss';
  }

  // Recrutar / seguir
  if (/\b(junte-se|entre para o grupo|entra no grupo|venha para minha equipe|recrutar|lute ao meu lado|seja meu aliado|seja minha aliada)\b/.test(t)) {
    return 'recruit';
  }
  if (/\b(me siga|siga-me|segue-me|vem comigo|venha comigo|me acompanhe|acompanhe-me|anda comigo|vamos juntos)\b/.test(t)) {
    return 'follow';
  }

  // Descansar / dormir
  if (/\b(va dormir|vai dormir|durma|deite|deita|use a cama|descanse|descansa|tire um cochilo|relaxe)\b/.test(t)) {
    return 'rest';
  }

  // Falar com outro personagem
  if (/\b(va falar com|vai falar com|converse com|fale com|avise|avisa|pergunte para|pergunte a|procure)\b/.test(t)) {
    return 'talk-to';
  }

  return undefined;
}

/**
 * Compactacao local de memoria por NLP extrativo (0ms, 0% GPU).
 */
export function compactMemoryNlp(
  prevSummary: string,
  formattedLines: string[],
  maxChars: number
): string {
  const pieces: string[] = [];
  if (prevSummary.trim()) {
    pieces.push(prevSummary.trim().slice(-Math.floor(maxChars * 0.45)));
  }
  for (const line of formattedLines.slice(-4)) {
    const clean = line.replace(/\s+/g, ' ').trim();
    if (clean) pieces.push(clean.slice(0, 110));
  }
  const merged = pieces.join(' | ');
  return merged.length > maxChars ? merged.slice(-maxChars) : merged;
}

type RoleArchetype =
  | 'elf'
  | 'dwarf'
  | 'guard'
  | 'innkeeper'
  | 'blacksmith'
  | 'mage'
  | 'rogue'
  | 'orc'
  | 'undead'
  | 'noble'
  | 'monster'
  | 'warrior';

function detectArchetype(mini: MiniatureData): RoleArchetype {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  const blob = norm(
    [
      mini.name,
      mini.assetName,
      mini.aiDescription,
      String(sheet.raceOrType || ''),
      String(sheet.classOrRole || ''),
    ].join(' ')
  );
  if (/\b(taverneir|estalajadeir|innkeeper|garcom|bardo)\b/.test(blob)) return 'innkeeper';
  if (/\b(ferreir|blacksmith|forja|runesmith)\b/.test(blob)) return 'blacksmith';
  if (/\b(guarda|paladin|cavaleiro|guard|oathkeeper|kingslayer|rei|king)\b/.test(blob)) return 'guard';
  if (/\b(duquesa|duchess|nobre|princes|conde|rainha|lord)\b/.test(blob)) return 'noble';
  if (/\b(elf|elfa|elfo|arqueir)\b/.test(blob)) return 'elf';
  if (/\b(anao|ana|dwarf|dwarven)\b/.test(blob)) return 'dwarf';
  if (/\b(mag|feitic|brux|necroman|cleric|sacerdot|lich|xama|shaman|sorcer|witch|monge|monk)\b/.test(blob)) return 'mage';
  if (/\b(ladin|assassin|rogue|nightblade|cacador|hunter|lobo|wolf)\b/.test(blob)) return 'rogue';
  if (/\b(orc|goblin|barbar)\b/.test(blob)) return 'orc';
  if (/\b(vampir|esquelet|morto-vivo|undead|reaper|ceifador|hollow|demon|anjo caido|serafim)\b/.test(blob)) return 'undead';
  if (sheet.isMonster) return 'monster';
  return 'warrior';
}

const AMBIENT_LINES: Record<RoleArchetype, readonly string[]> = {
  elf: [
    'O vento traz sinais estranhos hoje...',
    'Mantenho os olhos atentos a cada sombra.',
    'A floresta nunca esquece quem pisa nela.',
  ],
  dwarf: [
    'Aço bom nunca falha na hora certa.',
    'Um gole de cerveja cairia bem agora.',
    'Nada supera o trabalho bem forjado.',
  ],
  guard: [
    'Tudo calmo no perímetro por enquanto.',
    'Mantenham a ordem e ninguém se machuca.',
    'Olhos abertos — qualquer movimento suspeito será verificado.',
  ],
  innkeeper: [
    'O fogo está aceso e a caneca sempre cheia!',
    'Sempre chegam histórias novas por essa porta.',
    'Se quiser descansar ou beber algo, é só chamar.',
  ],
  blacksmith: [
    'Preciso manter a bigorna quente e as lâminas afiadas.',
    'Ferro bom pede paciência e braço firme.',
    'Se sua arma estiver cega, traga aqui.',
  ],
  mage: [
    'As correntes arcanas estão agitadas hoje...',
    'Sinto um eco antigo pairando sobre este lugar.',
    'Conhecimento exige silêncio e cautela.',
  ],
  rogue: [
    'Melhor ficar perto das sombras...',
    'Sempre tem alguém distraído por aqui.',
    'Ouvi passos — melhor observar antes de agir.',
  ],
  orc: [
    'Onde está a próxima luta de verdade?',
    'Meu machado está ficando entediado!',
    'Ninguém atravessa meu caminho sem pagar.',
  ],
  undead: [
    'O silêncio dos vivos dura tão pouco...',
    'Sinto o calor dos mortais por perto.',
    'As sombras aguardam pacientemente.',
  ],
  noble: [
    'Espero que os visitantes saibam se portar à altura.',
    'Cada detalhe desta corte precisa de vigilância.',
    'Há rumores interessantes circulando hoje.',
  ],
  monster: [
    'Grrr... sinto cheiro de presa por perto.',
    'Ninguém sai deste território ileso.',
  ],
  warrior: [
    'Lâmina pronta, mente tranquila.',
    'Bom momento para vigiar os arredores.',
    'Se houver perigo, estarei pronto.',
  ],
};

/**
 * Cerebro autonomo NLP leve (0ms, 0% GPU): decide a proxima acao do NPC livre
 * sem disparar chamadas em background para o Ollama/GPU.
 */
export function planAutonomousThinkNlp(req: ThinkRequest): ThinkResult {
  const role = detectArchetype(req.speaker);
  const hurt = isHurt(req.speaker);
  const seed = hashStr(`${req.roomId}:${req.speaker.id}:${Math.floor(Date.now() / 15000)}`);
  const roll = (seed % 100) / 100;

  // Ferido e tem cama perto -> descansar
  if (hurt && req.hasBed) {
    const bed = req.objects.find((o) => /cama|bed|leito/i.test(o.label));
    if (bed) {
      return {
        action: 'rest',
        targetId: bed.id,
        say: limitNpcSpeech('Preciso recuperar o fôlego por um instante...'),
        seconds: 28,
        thought: 'Ferido; descansando na cama próxima.',
      };
    }
  }

  // Ocasionalmente descansar se houver cama e nao estava descansando
  if (req.hasBed && roll < 0.12 && !/descans/i.test(req.lastAction || '')) {
    const bed = req.objects.find((o) => /cama|bed|leito/i.test(o.label));
    if (bed) {
      return {
        action: 'rest',
        targetId: bed.id,
        seconds: 24,
        thought: 'Pausa breve para descansar.',
      };
    }
  }

  // Conversar / aproximar de alguem proximo. A frequência segue a ficha:
  // quem gosta de conversar procura gente quase sempre; quem é calado, raramente.
  const chatty = chattinessOf(req.speaker);
  const talkChance = chatty === 'talkative' ? 0.75 : chatty === 'quiet' ? 0.1 : 0.36;
  if (req.people.length > 0 && roll < talkChance) {
    const target = pick(req.people, seed >> 3);
    const speak = roll < 0.18 ? limitNpcSpeech(pick(AMBIENT_LINES[role], seed >> 5)) : undefined;
    return {
      action: 'talk',
      targetId: target.id,
      say: speak,
      seconds: 20 + (seed % 16),
      thought: `Aproximando-se de ${target.label}.`,
    };
  }

  // Visitar um objeto do cenario (mesa, lareira, forja, porta, etc.)
  if (req.objects.length > 0 && roll < Math.min(0.9, talkChance + 0.26)) {
    const obj = pick(req.objects, seed >> 4);
    return {
      action: 'visit',
      targetId: obj.id,
      seconds: 22 + (seed % 18),
      thought: `Verificando ${obj.label}.`,
    };
  }

  // Ficar no posto observando (com fala ambiente ocasional)
  const say = roll > 0.84 ? limitNpcSpeech(pick(AMBIENT_LINES[role], seed >> 6)) : undefined;
  return {
    action: 'stay',
    say,
    seconds: 24 + (seed % 20),
    thought: 'Observando os arredores.',
  };
}

/**
 * Gerador de resposta NLP local em portugues (0ms, 0% GPU):
 * usado no modo 100% NLP ou como reserva instantanea caso o LLM esteja indisponivel.
 */
export function generateNpcReplyNlp(req: DialogueRequest): string {
  const role = detectArchetype(req.speaker);
  const text = norm(req.playerText || req.overheard || '');
  const otherName = String(req.other?.name || 'viajante').split('—')[0].trim();
  const speakerShort = String(req.speaker.name || 'NPC').split('—')[0].trim();
  const sceneName = String(req.scene?.name || '').trim();
  const hurt = isHurt(req.speaker);
  const p = profileOf(req.speaker);
  const seed = hashStr(`${req.speaker.id}:${text}:${Math.floor(Date.now() / 4000)}`);

  // 1. Se o servidor ja executou uma acao concreta ou deu replyHint, confirma naturalmente
  if (req.replyHint && req.replyHint.trim()) {
    return limitNpcSpeech(req.replyHint.trim());
  }
  if (req.worldAction) {
    const wa = norm(req.worldAction);
    if (wa.includes('seguir')) return limitNpcSpeech(`Certo, ${otherName}, vou logo atrás de você.`);
    if (wa.includes('parou') || wa.includes('espera')) return limitNpcSpeech('Entendido, fico por aqui aguardando.');
    if (wa.includes('descans') || wa.includes('cama')) return limitNpcSpeech('Boa ideia, vou descansar um pouco.');
    if (wa.includes('saiu') || wa.includes('afast')) return limitNpcSpeech('Está bem, já estou me retirando.');
  }

  // 2. Saudacao inicial ou "oi/ola"
  if (
    req.situation === 'playerGreet' ||
    /^(oi|ola|opa|salve|eae|e ai|bom dia|boa tarde|boa noite|saudacoes|hey|hello)\b/.test(text)
  ) {
    const greetings: Record<RoleArchetype, readonly string[]> = {
      elf: [
        `Saudações, ${otherName}. O que traz seus passos até aqui?`,
        `Que as estrelas guiem seu caminho, ${otherName}. Em que posso ajudar?`,
      ],
      dwarf: [
        `Saudações, ${otherName}! Fale logo o que precisa, que o aço não espera.`,
        `Bem-vindo, ${otherName}! Procura bom aço ou boas histórias?`,
      ],
      guard: [
        `Alto lá, ${otherName}. Tudo em ordem por aqui — do que precisa?`,
        `Saudações, ${otherName}. Mantenha a paz e diga como posso ajudar.`,
      ],
      innkeeper: [
        `Seja bem-vindo, ${otherName}! Sente-se, tem bebida quente e novidades frescas.`,
        `Ora, olá ${otherName}! O que vai querer hoje?`,
      ],
      blacksmith: [
        `Olá, ${otherName}! Precisa afiar uma lâmina ou forjar algo resistente?`,
        `Salve, ${otherName}! Cuidado com as faíscas — o que procura?`,
      ],
      mage: [
        `Saudações, ${otherName}. Senti sua presença antes mesmo de chegar.`,
        `Olá, ${otherName}. Busca conhecimento arcano ou conselho?`,
      ],
      rogue: [
        `Fale baixo, ${otherName}... o que você quer por aqui?`,
        `Ora, ${otherName}. Espero que traga algo lucrativo.`,
      ],
      orc: [
        `Fala, ${otherName}! Veio para lutar ou para conversar?`,
        `Hmm, ${otherName}. Diga logo o que quer.`,
      ],
      undead: [
        `Aproxima-te, ${otherName}... o que busca um mortal diante de mim?`,
        `Fale, ${otherName}, antes que minha paciência se esgote.`,
      ],
      noble: [
        `Boas-vindas, ${otherName}. A que devo a honra da sua visita?`,
        `Saudações, ${otherName}. Espero que traga boas notícias.`,
      ],
      monster: [
        `Grrr... por que fala comigo, ${otherName}?`,
      ],
      warrior: [
        `Saudações, ${otherName}. Minha espada está pronta — o que houve?`,
        `Olá, ${otherName}! Precisa de reforço ou informações?`,
      ],
    };
    return limitNpcSpeech(pick(greetings[role], seed));
  }

  // 3. Despedida
  if (/\b(tchau|adeus|ate logo|ate mais|falou|vou indo|ate breve)\b/.test(text)) {
    return limitNpcSpeech(
      pick(
        [
          `Até breve, ${otherName}. Cuide-se na estrada.`,
          `Que a sorte acompanhe seus passos, ${otherName}.`,
          `Estarei por aqui se precisar novamente.`,
        ],
        seed
      )
    );
  }

  // 4. Agradecimento
  if (/\b(obrigad|valeu|agradec|grato|grata)\b/.test(text)) {
    return limitNpcSpeech(
      pick(
        [
          `Não há de quê, ${otherName}. Conte comigo quando precisar.`,
          'Fico feliz em ajudar. Boa sorte adiante!',
        ],
        seed
      )
    );
  }

  // 5. Quem e voce / nome / historia
  if (/\b(quem e voce|seu nome|como se chama|sua historia|o que voce faz|qual sua classe)\b/.test(text)) {
    const desc = String(req.speaker.aiDescription || '').split('.')[0].trim();
    if (desc && desc.length <= 130) {
      return limitNpcSpeech(`Sou ${speakerShort}. ${desc}.`);
    }
    return limitNpcSpeech(`Sou ${speakerShort}. Faço minha parte para sobreviver e proteger o que importa por aqui.`);
  }

  // 6. Ferimentos / saude / cura
  if (/\b(ferid|machucad|vida|hp|cura|curar|como voce esta|tudo bem)\b/.test(text)) {
    if (hurt) {
      return limitNpcSpeech('Estou bem ferido, para ser sincero... uma poção ou descanso cairia muito bem.');
    }
    return limitNpcSpeech(
      pick(
        [
          `Estou inteiro e pronto para o que vier, ${otherName}. E você?`,
          'Tudo firme por aqui, sem nenhum arranhão grave.',
        ],
        seed
      )
    );
  }

  // 7. Monstros / inimigos / combate / perigo / orcs / dragoes
  if (/\b(monstro|inimig|orc|goblin|dragao|esqueleto|vampir|demon|perigo|ataque|luta|batalha|combate|bandido|ladrao)\b/.test(text)) {
    if (req.battleHistory && req.battleHistory.length > 0) {
      return limitNpcSpeech(`Ainda estou alerta depois da última briga: ${req.battleHistory[req.battleHistory.length - 1]}`);
    }
    if (p.cowardly) {
      return limitNpcSpeech('Nem fale nisso! Se aparecer algum monstro aqui, eu sou o primeiro a correr!');
    }
    return limitNpcSpeech(
      pick(
        [
          'Ouvi rumores de criaturas rondando as bordas da região. Mantenha sua arma por perto.',
          'Ainda não vi nenhum atacar de frente, mas o silêncio lá fora não me engana.',
          'Se eles aparecerem por aqui, vão se arrepender de ter cruzado nosso caminho.',
        ],
        seed
      )
    );
  }

  // 8. Onde estamos / lugar / mapa / caminho / portal
  if (/\b(onde estamos|que lugar|este lugar|aqui|mapa|caminho|portal|saida|cidade|vila|taverna|masmorra)\b/.test(text)) {
    if (sceneName) {
      return limitNpcSpeech(`Estamos em ${sceneName}. Fique de olho ao redor — sempre há algo escondido por aqui.`);
    }
    return limitNpcSpeech('Este lugar guarda muitas histórias e alguns perigos. Explore com atenção.');
  }

  // 9. Missao / rumor / novidade / ajuda / trabalho
  if (/\b(missao|quest|rumor|novidade|trabalho|recompensa|ouro|tesouro|ajuda|precisa de algo)\b/.test(text)) {
    return limitNpcSpeech(
      pick(
        [
          'Dizem que há algo valioso escondido além das redondezas, mas poucos tiveram coragem de ir conferir.',
          'Se procura trabalho, converse com os moradores e fique atento a qualquer ameaça que surgir.',
          'Um bom aventureiro sempre encontra ouro onde os outros só veem perigo.',
        ],
        seed
      )
    );
  }

  // 10. Comprar / vender / itens / arma / bebida
  if (/\b(comprar|vender|preco|item|espada|arco|pocao|cerveja|bebida|comida|armadura|forja)\b/.test(text)) {
    if (role === 'innkeeper') {
      return limitNpcSpeech('Temos hidromel gelado, ensopado quente e quartos limpos — é só puxar uma cadeira!');
    }
    if (role === 'blacksmith') {
      return limitNpcSpeech('Posso reforçar sua armadura e afiar sua lâmina. Aço de primeira qualidade!');
    }
    return limitNpcSpeech('Não sou mercador, mas se encontrar bom equipamento na viagem, guarde bem.');
  }

  // 11. Ofensa / ameaca
  if (/\b(idiota|burro|lixo|vou te matar|cala a boca|inutil|desgracado|covarde)\b/.test(text)) {
    if (p.cowardly) {
      return limitNpcSpeech('Ei, calma! Não quero confusão com você!');
    }
    return limitNpcSpeech(`Cuidado com essa língua, ${otherName}. Não teste a minha paciência.`);
  }

  // 12. Pergunta generica ou conversa livre
  if (text.includes('?')) {
    return limitNpcSpeech(
      pick(
        [
          `Boa pergunta, ${otherName}. Pelo que sei por aqui, vale a pena investigar de perto.`,
          `Não tenho certeza absoluta, ${otherName}, mas tudo indica que há mais nessa história.`,
          `Difícil dizer com precisão agora, mas fique atento aos sinais ao redor.`,
        ],
        seed
      )
    );
  }

  return limitNpcSpeech(
    pick(
      [
        `Entendo o que diz, ${otherName}. Vamos ver o que acontece a seguir.`,
        `Faz sentido, ${otherName}. Mantenho os olhos abertos por aqui.`,
        ...AMBIENT_LINES[role],
      ],
      seed
    )
  );
}
