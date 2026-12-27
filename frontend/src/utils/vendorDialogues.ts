import type { MiniatureData } from '../types/vtt';

export type VendorKind = 'merchant' | 'blacksmith';

export type VendorDialogueEvent =
  | 'greeting'
  | 'browse_buy'
  | 'browse_sell'
  | 'browse_craft'
  | 'buy_success'
  | 'buy_potion'
  | 'buy_tool'
  | 'buy_no_gold'
  | 'sell_success'
  | 'sell_empty'
  | 'craft_success'
  | 'craft_missing'
  | 'tan_success'
  | 'tan_missing'
  | 'bargain_success'
  | 'bargain_fail'
  | 'chat'
  | 'farewell';

const MERCHANT_LINES: Record<VendorDialogueEvent, readonly string[]> = {
  greeting: [
    'Heh heh heh... Bem-vindo, estranho! O que está comprando hoje?',
    'Ah, chegou em boa hora, estranho! Tenho mercadorias raras esperando por um bom comprador.',
    'Opa, viajante! Veio gastar esse ouro pesado ou trouxe tesouros nessa mochila?',
    'Heh heh... Sempre um prazer fazer negócios. Chegue mais perto e veja o que tenho, estranho.',
  ],
  browse_buy: [
    'O que está comprando? Só tenho coisa boa por aqui, estranho!',
    'Dê uma boa olhada... Cada item deste balcão pode salvar sua pele lá fora. Heh heh!',
    'Escolha com calma, viajante. Qualidade assim não se acha em qualquer estrada!',
  ],
  browse_sell: [
    'O que está vendendo? Mostre-me seus tesouros, estranho!',
    'Heh heh... Adoro peças raras e caça fresca. Bote no balcão que eu pago bem!',
    'Vamos ver o que você trouxe das suas viagens... Eu sempre ofereço ouro vivo!',
  ],
  browse_craft: [
    'Para forjar armaduras pesadas, procure o Mestre Ferreiro. Eu cuido dos suprimentos, estranho!',
  ],
  buy_success: [
    'Heh heh heh... Obrigado! Escolha de bom gosto, estranho!',
    'Excelente escolha, viajante! Faça bom uso disso lá fora.',
    'Ah! Negócio fechado! Heh heh... obrigado, estranho!',
  ],
  buy_potion: [
    'Ah, escolha sábia, estranho! Uma boa poção já tirou muitos heróis da beira do abismo. Heh heh... obrigado!',
    'Vermelha, pura e salvadora! Nunca viaje sem uma dessas, estranho. Obrigado!',
  ],
  buy_tool: [
    'Ferramenta de primeira! Vai arrancar ferro daquelas pedras num piscar de olhos. Heh heh... obrigado!',
    'Boa pedida, estranho! Quem trabalha bem equipado enche os bolsos rápido. Obrigado!',
  ],
  buy_no_gold: [
    'Não basta apenas olhar, estranho... Faltam moedas para levar isso!',
    'Heh... Sem ouro suficiente, viajante. Pesque, minere ou me venda algo da mochila!',
    'Bolsos leves hoje? Traga mais moedas e fechamos negócio, estranho.',
  ],
  sell_success: [
    'Ah! Eu compro isso por um bom preço! Heh heh... obrigado!',
    'Belo achado, estranho! Ouro tilintando direto na sua mão.',
    'Heh heh... Isso vai valer uma fortuna na capital. Tem mais alguma coisa para vender?',
  ],
  sell_empty: [
    'Hmm... Nada que eu possa comprar aí dentro, estranho. Traga peixes, frutas, minérios ou couro!',
    'Mochila vazia de mercadorias, viajante. Explore os arredores e volte para negociar!',
  ],
  craft_success: [
    'Heh heh... Belo trabalho, estranho!',
  ],
  craft_missing: [
    'Ainda faltam materiais para isso, estranho.',
  ],
  tan_success: [
    'Couro fino! Vale boas moedas.',
  ],
  tan_missing: [
    'Falta couro cru para isso, estranho.',
  ],
  bargain_success: [
    'Heh heh heh! Você é bom de lábia, estranho... Fechado! 15% de vantagem só nesta visita!',
    'Hahaha, gostei da sua ousadia! Tudo bem, viajante — faço preço de amigo hoje!',
  ],
  bargain_fail: [
    'Heh... Boa tentativa, estranho, mas minhas mercadorias valem cada moeda!',
    'Nem pensar, viajante! Preço é preço — qualidade assim não cai do céu.',
  ],
  chat: [
    'Um conselho de amigo, estranho: os peixes raros da Baía Dourada pagam muito bem se você tiver paciência.',
    'Heh heh... Cuidado com as ruínas na ilha ao sul. Quem vai sem poção costuma virar freguês do coveiro!',
    'Se trouxer minério de ferro das colinas e couro das feras, o Mestre Ferreiro forja armaduras dignas de lenda.',
    'Entre nós, estranho: quanto mais você negocia, mais afiada fica sua persuasão nas próximas pechinchas.',
    'Não descuide da fome nem do cansaço, viajante. Um herói exausto erra o golpe na hora decisiva. Heh heh!',
  ],
  farewell: [
    'Heh heh... Volte sempre, estranho!',
    'Cuide-se pelas estradas, viajante. Estarei por aqui esperando!',
    'Até logo, estranho! Traga mais tesouros na próxima visita!',
  ],
};

const BLACKSMITH_LINES: Record<VendorDialogueEvent, readonly string[]> = {
  greeting: [
    'Hah! Chegue mais perto da brasa, estranho! Veio forjar aço de verdade ou negociar materiais?',
    'Bem-vindo à minha forja, viajante! O que vamos martelar hoje?',
    'Heh... Olhe só quem apareceu. Precisa de uma armadura que segure golpe de monstro?',
    'Entre, estranho! A bigorna está quente e tenho trabalho fino para quem tem ouro e coragem.',
  ],
  browse_craft: [
    'Aqui é aço temperado no fogo vivo! Escolha o modelo e traga os materiais, estranho.',
    'Minhas melhores peças... Ferro puro, couro firme e martelo pesado. Qual vai encarar?',
    'Dê uma olhada nos projetos da forja, viajante. Cada placa aqui salva uma vida!',
  ],
  browse_buy: [
    'Precisando de couro curtido, tábuas, picareta ou poção? Tenho reserva aqui na oficina, estranho!',
    'O que está comprando? Material de oficina de primeira qualidade, sem enganação!',
  ],
  browse_sell: [
    'Tem minério, peles ou equipamento sobrando? Bote na bancada — eu pago em ouro na hora!',
    'O que está vendendo, estranho? Se for bom material, minha forja aproveita tudo!',
  ],
  buy_success: [
    'Hah! Boa escolha, estranho! Material firme de verdade. Obrigado!',
    'Fechado, viajante! Que lhe sirva bem nas estradas!',
    'Heh... Obrigado! Quando precisar de mais suprimentos, sabe onde me encontrar.',
  ],
  buy_potion: [
    'Esperto, estranho! Até a melhor armadura precisa de uma poção de reserva. Obrigado!',
  ],
  buy_tool: [
    'Essa picareta foi temperada por mim! Vai arrancar ferro da rocha como manteiga. Obrigado, estranho!',
  ],
  buy_no_gold: [
    'O carvão da forja não sai de graça, estranho... Precisa de mais ouro para levar isso!',
    'Bolsos curtos hoje, viajante? Minere um pouco ou venda materiais para juntar moedas!',
  ],
  sell_success: [
    'Bom material! Vai direto para os meus estoques. Tome aqui seu ouro, estranho!',
    'Hah! Negócio fechado! Mais alguma coisa nessa mochila para vender?',
    'Excelente, viajante! Pago bem por material honesto. Obrigado!',
  ],
  sell_empty: [
    'Não vejo nada na sua mochila que eu possa comprar agora, estranho. Traga minérios, peles ou caça!',
  ],
  craft_success: [
    'Hah! Obra-prima! Essa armadura aguenta até baforada de dragão. Vista com orgulho, estranho!',
    'Ouça o som desse aço, viajante... Perfeição pura! Abra sua Bolsa 3D para equipar!',
    'Heh heh... Trabalho digno de um mestre! Obrigado pelos negócios, estranho!',
  ],
  craft_missing: [
    'Aço bom não nasce do ar, estranho! Faltam moedas ou materiais para forjar essa peça.',
    'Traga mais ferro e couro curtido, viajante — aí sim a bigorna canta!',
  ],
  tan_success: [
    'Couro curtido no capricho! Macio por dentro, resistente por fora. Pronto para armadura!',
    'Hah! Dois couros crus viraram couro de primeira. Agora sim dá para trabalhar!',
  ],
  tan_missing: [
    'Preciso de pelo menos 2 Couros Crus para curtir, estranho. Cace criaturas e recolha a carcaça!',
  ],
  bargain_success: [
    'Hah! Você negocia firme como golpe de martelo! Fechado: 15% de vantagem hoje na forja e nas trocas!',
    'Hahaha, gostei da sua firmeza, estranho! Faço preço especial nesta visita!',
  ],
  bargain_fail: [
    'Heh... Boa lábia, estranho, mas manter a fornalha acesa custa caro! Fica no preço normal.',
    'Nada feito, viajante! Trabalho artesanal desse nível vale cada moeda de ouro.',
  ],
  chat: [
    'O veio de ferro na colina tem minério excelente. Com uma picareta de ferro você tira quase o dobro!',
    'Se abater monstros nas ruínas costeiras, recolha o couro cru da carcaça. Eu curto ele aqui na hora!',
    'A Armadura de Aço Negro é meu orgulho... Seis minérios de ferro, três couros curtidos e fogo alto.',
    'Dica de ferreiro, estranho: depois de forjar uma armadura, abra sua Bolsa 3D para vestir no personagem!',
    'Se estiver curto de ouro, venda peixes e frutas ou negocie comigo antes de comprar — às vezes eu cedo um desconto. Hah!',
  ],
  farewell: [
    'Mantenha a lâmina afiada e a armadura firme, estranho! Volte sempre!',
    'Hah! Que o bom aço proteja suas costas lá fora, viajante!',
    'Até a próxima, estranho! A fornalha estará acesa quando você voltar!',
  ],
};

export function pickVendorDialogue(
  kind: VendorKind,
  event: VendorDialogueEvent,
  previousLine?: string | null
): string {
  const bank = kind === 'blacksmith' ? BLACKSMITH_LINES : MERCHANT_LINES;
  const options = bank[event] || bank.greeting;
  if (options.length <= 1) return options[0] || '';
  const filtered = previousLine ? options.filter((line) => line !== previousLine) : options;
  const pool = filtered.length > 0 ? filtered : options;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function buildVendorNpcTemplate(
  kind: VendorKind,
  x: number,
  z: number,
  rotationY: number,
  sceneId: string
): MiniatureData {
  const isBlacksmith = kind === 'blacksmith';
  return {
    id: `mini-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`,
    name: isBlacksmith ? 'Mestre Ferreiro' : 'Mercador Misterioso',
    format: 'glb',
    assetId: isBlacksmith ? 'cat:quaternius-knight' : 'cat:quaternius-dark-paladin',
    assetName: isBlacksmith ? 'Mestre Ferreiro' : 'Mercador Misterioso',
    remoteUrl: '/models/quaternius/characters/human_male.glb',
    x,
    z,
    rotationY,
    sceneId,
    footprint: 1,
    scaleMultiplier: 1,
    fixZUp: false,
    modelRotX: 0,
    modelRotY: 0,
    modelRotZ: 0,
    showBase: true,
    baseStyle: isBlacksmith ? 'cobble' : 'rune',
    color: isBlacksmith ? '#f59e0b' : '#8b5cf6',
    finish: 'original',
    hp: 45,
    maxHp: 45,
    ownerName: '__GM__',
    isPropOnly: false,
    aiControlled: true,
    aiDescription: isBlacksmith
      ? 'Mestre ferreiro carismático e orgulhoso do seu aço. Negocia armaduras, materiais e ferramentas falando com entusiasmo e frases marcantes como um mercador clássico.'
      : 'Mercador misterioso de capuz escuro no estilo do Mercador de Resident Evil 4. Fala com "Heh heh...", chama clientes de "estranho" ou "viajante", negocia compras, vendas e pechinchas.',
    collision: true,
    collisionWidth: 1,
    collisionDepth: 1,
    autoRig: false,
    modularEquipment: isBlacksmith
      ? {
          race: 'human_male',
          skinTone: 'light',
          hair: 'hair_parted',
          beard: true,
          torso: 'peasant',
          arms: 'peasant',
          legs: 'ranger',
          boots: 'ranger',
          hood: false,
          pauldrons: false,
          belts: true,
          bracers: true,
          kneepads: false,
          rangerVariant: 2,
          peasantVariant: 2,
          metallicArmor: true,
          armorTint: '#5c402c',
          rightHandWeapon: 'none',
          leftHandWeapon: 'none',
        }
      : {
          race: 'human_male',
          skinTone: 'light',
          hair: 'none',
          beard: true,
          torso: 'peasant',
          arms: 'peasant',
          legs: 'ranger',
          boots: 'ranger',
          hood: true,
          pauldrons: true,
          belts: true,
          bracers: true,
          kneepads: false,
          rangerVariant: 2,
          peasantVariant: 3,
          metallicArmor: false,
          armorTint: '#252136',
          rightHandWeapon: 'none',
          leftHandWeapon: 'none',
        },
    adventureStation: { kind },
    sheet: {
      raceOrType: 'Humano',
      classOrRole: isBlacksmith ? 'Mestre Ferreiro' : 'Mercador Misterioso',
      levelOrCr: 'Nv 5',
      ac: isBlacksmith ? 16 : 14,
      speed: '30 ft (6 casas)',
      initiativeBonus: 1,
      stats: {
        str: isBlacksmith ? 18 : 11,
        dex: isBlacksmith ? 11 : 14,
        con: isBlacksmith ? 16 : 12,
        int: 13,
        wis: 14,
        cha: isBlacksmith ? 14 : 17,
      },
      attacks: [
        isBlacksmith
          ? { name: 'Martelo da Forja', bonus: '+6', damage: '1d8+4 Concussao' }
          : { name: 'Adaga Oculta', bonus: '+5', damage: '1d4+2 Perfurante' },
      ],
      abilities: isBlacksmith
        ? 'Forja Mestre, Tempera de Aco, Negociacao da Oficina.'
        : 'Avaliador de Reliquias, Estoque Oculto, Barganha Afiada.',
      equipment: isBlacksmith
        ? 'Martelo pesado, avental de couro, tenazes e lingotes de ferro.'
        : 'Manto com capuz escuro, bolsas cheias de pocoes, ferramentas e reliquias.',
      notes: isBlacksmith
        ? 'Atende aventureiros na forja, compra materiais e forja armaduras.'
        : 'Atende aventureiros na loja com frases marcantes estilo mercador de Resident Evil 4.',
      aiContext: isBlacksmith
        ? 'Voce e o Mestre Ferreiro da forja. Fala com entusiasmo, chama o cliente de "estranho" ou "viajante", adora falar sobre aco, armaduras e materiais, e sempre negocia preco.'
        : 'Voce e um Mercador Misterioso inspirado no Mercador de Resident Evil 4. Usa risadas curtas ("Heh heh..."), chama o cliente de "estranho" ou "viajante", pergunta "O que esta comprando?" ou "O que esta vendendo?" e adora boas negociacoes.',
      isMonster: false,
      hiddenFromPlayers: false,
    },
  };
}
