import {
  chattinessOf,
  clanOf,
  isHurt,
  isShopVendorMini,
  profileOf,
  temperamentOf,
} from './npc-personality';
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
    !/^(pode|poderia|consegue|vai|va|mande|manda|ordene|chame|quer|vamos|bora)\b/.test(t);
  if (looksLikeQuestion) return undefined;
  if (/^(eu vou|estou indo|vou dormir|vou descansar|preciso descansar|vou pescar|vou minerar)\b/.test(t)) {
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

  // Pescar juntos / pedir para pescar
  if (
    /\b(vamos pescar|bora pescar|va pescar|vai pescar|pesque|pesca comigo|pescar comigo|pescar juntos?|quer pescar|pode pescar|jogue a linha|joga a linha|vamos a pesca|pescaria juntos?)\b/.test(
      t
    )
  ) {
    return 'fish';
  }

  // Minerar juntos / pedir para minerar
  if (
    /\b(vamos minerar|bora minerar|va minerar|vai minerar|minere|minera comigo|minerar comigo|minerar juntos?|quer minerar|pode minerar|quebrar pedra|extrair minerio|bater na pedra|pegar minerio)\b/.test(
      t
    )
  ) {
    return 'mine';
  }

  // Descansar / dormir
  if (
    /\b(va dormir|vai dormir|durma|deite|deita|use a cama|descanse|descansa|vamos descansar|bora descansar|descansar comigo|descansar um pouco|va repousar|vai repousar|tire um cochilo|relaxe)\b/.test(
      t
    )
  ) {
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
  | 'merchant'
  | 'blacksmith'
  | 'mage'
  | 'rogue'
  | 'orc'
  | 'undead'
  | 'noble'
  | 'monster'
  | 'warrior';

function detectArchetype(mini: MiniatureData): RoleArchetype {
  const stationKind = mini.adventureStation?.kind;
  if (stationKind === 'merchant') return 'merchant';
  if (stationKind === 'blacksmith') return 'blacksmith';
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
  if (/\b(mercador|mercadora|comerciante|vendedor|vendedora|lojista|merchant|mascate|feirante)\b/.test(blob)) return 'merchant';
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
  merchant: [
    'Heh heh heh... o que vai comprar hoje, estranho?',
    'Tenho mercadoria rara sob o manto... chegue mais perto, estranho.',
    'Se tiver saque ou tesouro sobrando, eu pago um preço justo!',
    'Bons negócios mantêm a gente vivo por estas bandas, heh heh...',
  ],
  blacksmith: [
    'A forja está ardendo! Traga couro ou minério que eu bato aço de verdade.',
    'Heh... uma armadura bem temperada vale mais que mil rezas na masmorra.',
    'Precisa reforçar o equipamento ou negociar na bigorna? Chegue mais, estranho!',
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
 * respeitando temperamento individual, cla/rivalidade, bebidas, cadeiras,
 * rodas de conversa, danca e cantoria — inclusive quando o Mestre coloca NPCs do zero.
 */
export function planAutonomousThinkNlp(req: ThinkRequest): ThinkResult {
  const role = detectArchetype(req.speaker);
  const temp = temperamentOf(req.speaker);
  const clan = clanOf(req.speaker);
  const hurt = isHurt(req.speaker);
  const seed = hashStr(`${req.roomId}:${req.speaker.id}:${Math.floor(Date.now() / 12000)}`);
  const roll = (seed % 100) / 100;
  const roll2 = ((seed >> 7) % 100) / 100;

  // Mercadores e ferreiros nunca abandonam a loja/forja para atender clientes.
  if (isShopVendorMini(req.speaker) || role === 'merchant' || role === 'blacksmith') {
    return {
      action: 'stay',
      seconds: 26 + (seed % 18),
      thought: role === 'blacksmith' ? 'Mantendo a forja acesa no posto.' : 'Atendendo a loja e chamando fregueses.',
    };
  }

  // Ferido e tem cama perto -> descansar
  if (hurt && req.hasBed) {
    const bed = req.objects.find((o) => /cama|bed|leito/i.test(o.label));
    if (bed) {
      return {
        action: 'rest',
        targetId: bed.id,
        seconds: 28,
        thought: 'Ferido; descansando na cama próxima.',
      };
    }
  }

  // Monstros e mortos-vivos mantêm rotina própria de criatura (sem dançar nem cantar no bar).
  if (role === 'monster' || role === 'undead' || req.speaker.sheet?.isMonster) {
    if (req.people.length > 0 && roll < 0.35) {
      const target = pick(req.people, seed >> 3);
      return {
        action: 'talk',
        targetId: target.id,
        seconds: 18 + (seed % 14),
        thought: `Observando e se aproximando de ${target.label}.`,
      };
    }
    if (req.objects.length > 0 && roll < 0.65) {
      const obj = pick(req.objects, seed >> 4);
      return {
        action: 'visit',
        targetId: obj.id,
        seconds: 20 + (seed % 16),
        thought: `Rondando ${obj.label}.`,
      };
    }
    return {
      action: 'stay',
      seconds: 22 + (seed % 18),
      thought: 'Espreitando o território.',
    };
  }

  // Escolhe parceiros dando forte preferência a quem ele confia e ao mesmo clã, evitando rivais.
  const sameClanSet = new Set(req.sameClanNearbyIds || []);
  const trustedSet = new Set(req.trustedNearbyIds || []);
  const rivalClanSet = new Set(req.rivalClanNearbyIds || []);
  const trustedPeople = req.people.filter((p) => trustedSet.has(p.id) || sameClanSet.has(p.id));
  const sameClanPeople = req.people.filter((p) => sameClanSet.has(p.id));
  const friendlyPeople = req.people.filter((p) => !rivalClanSet.has(p.id));
  const preferredSocialTarget =
    trustedPeople.length > 0
      ? pick(trustedPeople, seed >> 3)
      : friendlyPeople.length > 0
        ? pick(friendlyPeople, seed >> 3)
        : undefined;

  const speakerBlob = norm(
    [
      req.speaker.name,
      req.speaker.assetName,
      req.speaker.aiDescription,
      String(((req.speaker.sheet || {}) as Record<string, unknown>).classOrRole || ''),
      String(req.speaker.adventureStation?.kind || ''),
    ].join(' ')
  );
  const isFisherRole =
    req.speaker.adventureStation?.kind === 'fishing' ||
    /\b(pescador|pescadora|fishing|fisher|angler|marinheir|barqueir|cacador|cacadora|ranger|patrulheir)\b/.test(
      speakerBlob
    );
  const isMinerRole =
    /\b(minerador|mineradora|miner|pedreir|escavador|garimpeir)\b/.test(speakerBlob) ||
    role === 'dwarf';

  // 0a. Cooperação por confiança: se um amigo/aliado (NPC ou jogador) em quem ele
  // confia está pescando, minerando ou descansando agora, ele se junta à atividade!
  if (req.trustedCoopActivity) {
    const coop = req.trustedCoopActivity;
    const joinChance = temp === 'loner' || temp === 'grumpy' ? 0.28 : 0.72;
    const repeating =
      (coop.kind === 'fish' && /pescand/i.test(req.lastAction || '')) ||
      (coop.kind === 'mine' && /minerand/i.test(req.lastAction || '')) ||
      (coop.kind === 'rest' && /descans|deitad/i.test(req.lastAction || ''));
    if (!repeating && roll2 < joinChance) {
      if (coop.kind === 'fish' && req.hasFishing) {
        return {
          action: 'fish',
          targetId: coop.partnerId,
          seconds: 48,
          thought: `Confio em ${coop.partnerName}; vou pescar junto na margem.`,
        };
      }
      if (coop.kind === 'mine' && req.hasMining) {
        return {
          action: 'mine',
          targetId: coop.partnerId,
          seconds: 44,
          thought: `Confio em ${coop.partnerName}; vou ajudar a minerar os veios.`,
        };
      }
      if (coop.kind === 'rest' && req.hasBed) {
        return {
          action: 'rest',
          targetId: coop.partnerId,
          seconds: 60,
          thought: `Como confio em ${coop.partnerName}, vou aproveitar para descansar por perto.`,
        };
      }
    }
  }

  // 0b. Atividades interativas do mundo: pescar, minerar e descansar naturalmente!
  if (req.hasFishing && !/pescand/i.test(req.lastAction || '')) {
    const fishChance = isFisherRole
      ? 0.76
      : temp === 'loner' || temp === 'stoic' || role === 'elf' || role === 'rogue'
        ? 0.36
        : 0.22;
    if (roll < fishChance) {
      return {
        action: 'fish',
        seconds: 48,
        thought: isFisherRole
          ? 'Hora de lançar a linha na água.'
          : 'Aproveitando a água tranquila para pescar um pouco.',
      };
    }
  }

  if (req.hasMining && !/minerand/i.test(req.lastAction || '')) {
    const mineChance = isMinerRole
      ? 0.76
      : role === 'orc' || role === 'warrior' || temp === 'drinker' || temp === 'stoic'
        ? 0.28
        : 0.16;
    if (roll2 < mineChance) {
      return {
        action: 'mine',
        seconds: 44,
        thought: isMinerRole
          ? 'Hora de bater a picareta nos veios de minério.'
          : 'Extraindo um pouco de minério das rochas próximas.',
      };
    }
  }

  if (req.hasBed && !/descans|deitad/i.test(req.lastAction || '')) {
    const restChance = temp === 'loner' || temp === 'grumpy' || temp === 'noble' ? 0.28 : 0.20;
    if (((seed >> 11) % 100) / 100 < restChance) {
      const bed = req.objects.find((o) => /cama|bed|leito/i.test(o.label));
      return {
        action: 'rest',
        targetId: bed?.id,
        seconds: 55,
        thought: 'Dando uma pausa para deitar e recuperar as energias.',
      };
    }
  }

  const hasDrinkInHand = Boolean(req.speaker.heldDrink);
  const canGrabDrink = Boolean(req.hasDrink) || (!hasDrinkInHand && (temp === 'drinker' || temp === 'festive'));
  const tableOrHearth = req.objects.find((o) => /mesa|table|balcao|bar|fogueira|lareira|braseiro|campfire/i.test(o.label));
  const seatObj = req.objects.find((o) => /cadeira|banco|banqueta|chair|bench|stool|trono/i.test(o.label));
  const drinkObj = req.objects.find((o) => /barril|barrel|bebida|vinho|cerveja|caneca|calice|balcao|prateleira/i.test(o.label));

  // 1. Bardo ou cantor espontâneo: puxa a cantoria no salão quando ninguém está cantando!
  if (req.canSing && !/cantando/i.test(req.lastAction || '')) {
    const singChance = temp === 'bard' ? 0.64 : (req.sceneNpcCount || 1) >= 3 ? 0.34 : 0.16;
    if (roll < singChance) {
      return {
        action: 'sing',
        seconds: 34,
        thought: `Preparando uma canção para animar o salão (${clan.label}).`,
      };
    }
  }

  // 2. Temperamento solitário ou rabugento: prefere isolamento no canto e bebida sozinho.
  if (temp === 'loner' || temp === 'grumpy') {
    if (!hasDrinkInHand && canGrabDrink && roll < 0.32) {
      return {
        action: 'drink',
        targetId: drinkObj?.id,
        seconds: 26,
        thought: 'Indo pegar uma bebida para tomar em paz no canto.',
      };
    }
    if (roll < 0.72) {
      return {
        action: 'solitude',
        seconds: 32 + (seed % 20),
        thought: `Afastando-se da algazarra para ficar isolado (${clan.label}).`,
      };
    }
    if (sameClanPeople.length > 0 && roll < 0.88) {
      const mate = pick(sameClanPeople, seed >> 4);
      return {
        action: 'gather',
        targetId: mate.id,
        seconds: 24,
        thought: `Conversando reservadamente com ${mate.label} do mesmo clã.`,
      };
    }
    return {
      action: 'stay',
      seconds: 26 + (seed % 18),
      thought: 'Observando o salão em silêncio.',
    };
  }

  // 3. Festivo / animado: adora dançar quando há cantor/dança, beber e juntar roda!
  if (temp === 'festive') {
    const danceChance = req.hasActiveSinger ? 0.56 : req.hasActiveDancer ? 0.45 : 0.22;
    if (roll < danceChance && !/dan[çc]ando/i.test(req.lastAction || '')) {
      return {
        action: 'dance',
        targetId: req.activeSingerId || req.activeDancerId,
        seconds: 24 + (seed % 14),
        thought: req.hasActiveSinger ? 'Entrando na dança ao som da música!' : 'Animando o salão com uma dança!',
      };
    }
    if (!hasDrinkInHand && canGrabDrink && roll < danceChance + 0.24) {
      return {
        action: 'drink',
        targetId: drinkObj?.id,
        seconds: 24,
        thought: 'Buscando uma rodada para brindar com o pessoal!',
      };
    }
    if ((req.hasGathering || preferredSocialTarget || tableOrHearth) && roll < 0.86) {
      return {
        action: 'gather',
        targetId: preferredSocialTarget?.id || req.gatheringTargetId || tableOrHearth?.id,
        seconds: 26 + (seed % 14),
        thought: `Juntando a roda animada (${clan.label}).`,
      };
    }
    if (req.hasSeat) {
      return {
        action: 'sit',
        targetId: seatObj?.id,
        seconds: 28,
        thought: 'Puxando uma cadeira para descansar o pé.',
      };
    }
  }

  // 4. Boêmio / bom de copo: sempre atrás da caneca, mesa com o clã e cantoria!
  if (temp === 'drinker') {
    if (!hasDrinkInHand && canGrabDrink && roll < 0.46) {
      return {
        action: 'drink',
        targetId: drinkObj?.id,
        seconds: 26,
        thought: 'Indo encher a caneca no bar!',
      };
    }
    if (req.hasActiveSinger && roll2 < 0.36 && !/dan[çc]ando/i.test(req.lastAction || '')) {
      return {
        action: 'dance',
        targetId: req.activeSingerId,
        seconds: 22,
        thought: 'Balançando no ritmo da cantoria com a caneca cheia!',
      };
    }
    if (req.hasSeat && roll < 0.72) {
      return {
        action: 'sit',
        targetId: seatObj?.id,
        seconds: 32 + (seed % 16),
        thought: 'Sentando à mesa para beber e jogar conversa fora.',
      };
    }
    if (preferredSocialTarget || tableOrHearth) {
      return {
        action: 'gather',
        targetId: preferredSocialTarget?.id || tableOrHearth?.id,
        seconds: 26,
        thought: `Brindando em roda com ${clan.label}.`,
      };
    }
  }

  // 5. Sociável / bardo (fora da cantoria) / nobre / estoico: equilíbrio entre roda do clã, bebida, mesa e dança.
  if (req.hasActiveSinger && (temp === 'social' || temp === 'bard') && roll < 0.24) {
    return {
      action: 'dance',
      targetId: req.activeSingerId,
      seconds: 22,
      thought: 'Aproveitando a música para dançar perto da roda.',
    };
  }
  if (!hasDrinkInHand && canGrabDrink && roll < 0.34) {
    return {
      action: 'drink',
      targetId: drinkObj?.id,
      seconds: 24,
      thought: temp === 'noble' ? 'Buscando um bom cálice de vinho.' : 'Indo buscar uma bebida.',
    };
  }
  if ((preferredSocialTarget || req.hasGathering || tableOrHearth) && roll < 0.64) {
    return {
      action: 'gather',
      targetId: preferredSocialTarget?.id || req.gatheringTargetId || tableOrHearth?.id,
      seconds: 24 + (seed % 16),
      thought: `Reunindo-se com o grupo (${clan.label}).`,
    };
  }
  if (req.hasSeat && roll < 0.84) {
    return {
      action: 'sit',
      targetId: seatObj?.id,
      seconds: 30 + (seed % 18),
      thought: 'Sentando-se em uma cadeira para conversar e observar o salão.',
    };
  }

  // Ocasionalmente descansar se houver cama e nao estava descansando
  if (req.hasBed && roll < 0.9 && !/descans/i.test(req.lastAction || '')) {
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

  const chatty = chattinessOf(req.speaker);
  const talkTarget = preferredSocialTarget || (req.people.length > 0 ? pick(req.people, seed >> 3) : undefined);
  if (talkTarget && chatty !== 'quiet' && roll < 0.92) {
    return {
      action: 'talk',
      targetId: talkTarget.id,
      seconds: 20 + (seed % 14),
      thought: `Aproximando-se de ${talkTarget.label}.`,
    };
  }

  if (req.objects.length > 0 && roll < 0.96) {
    const obj = pick(req.objects, seed >> 4);
    return {
      action: 'visit',
      targetId: obj.id,
      seconds: 20 + (seed % 16),
      thought: `Verificando ${obj.label}.`,
    };
  }

  return {
    action: 'stay',
    seconds: 22 + (seed % 18),
    thought: 'Observando o movimento do salão.',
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
      merchant: [
        `Bem-vindo, estranho! Heh heh heh... o que está comprando hoje, ${otherName}?`,
        `Ora, ora... chegue mais perto, ${otherName}! Tenho coisas raras à venda sob o manto.`,
        `Boas-vindas ao balcão, estranho! Compro seu saque e vendo o que mantém você vivo.`,
      ],
      blacksmith: [
        `Bem-vindo à forja, estranho! Heh... o que vamos martelar ou reforçar hoje, ${otherName}?`,
        `Salve, ${otherName}! O fogo está quente e o martelo pronto — traga couro, minério e ouro!`,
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
    if (role === 'merchant') {
      return limitNpcSpeech(
        pick(
          [
            `Heh heh heh... volte sempre, estranho!`,
            `Até a próxima, ${otherName}! Guarde bem esse ouro e volte inteiro.`,
          ],
          seed
        )
      );
    }
    if (role === 'blacksmith') {
      return limitNpcSpeech(
        pick(
          [
            `Volte quando sua lâmina cegar ou precisar de aço novo, estranho!`,
            `Vá firme, ${otherName}! Se o escudo rachar, a forja vai estar acesa.`,
          ],
          seed
        )
      );
    }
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
    if (role === 'merchant') {
      return limitNpcSpeech(`Heh heh heh... obrigado você, estranho! É sempre um prazer fazer negócios.`);
    }
    if (role === 'blacksmith') {
      return limitNpcSpeech(`Disponha, ${otherName}! Cuide bem desse aço que ele cuida de você.`);
    }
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

  // 10. Comprar / vender / negociar / itens / arma / bebida / forja
  if (/\b(comprar|vender|preco|desconto|negoci|barganh|item|itens|loja|mercadoria|espada|arco|pocao|cerveja|bebida|comida|armadura|forja|couro|minerio|ferro|prata|escudo)\b/.test(text)) {
    if (role === 'merchant') {
      return limitNpcSpeech(
        pick(
          [
            'Heh heh heh... tenho poções, mantimentos, ferramentas e pago bem pela sua pilhagem! Podemos até negociar o preço se tiver boa lábia, estranho.',
            'O que está comprando — ou vendendo — hoje, estranho? Abra o balcão comigo e vamos fechar negócio!',
          ],
          seed
        )
      );
    }
    if (role === 'innkeeper') {
      return limitNpcSpeech('Temos hidromel gelado, ensopado quente e quartos limpos — é só puxar uma cadeira!');
    }
    if (role === 'blacksmith') {
      return limitNpcSpeech(
        pick(
          [
            'Posso curtir couro e forjar armaduras de couro, ferro ou prata na hora! Se souber negociar, até conversamos sobre o ouro, estranho.',
            'Traga seu couro e minério para a bigorna! Aqui só sai aço firme de verdade.',
          ],
          seed
        )
      );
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
