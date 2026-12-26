import type { MiniatureData, RoomState } from '../types/vtt';

export interface SupportSurfaceSpec {
  /** Meia-largura da superfície plana superior (eixo X local). */
  halfW: number;
  /** Meia-profundidade da superfície plana superior (eixo Z local). */
  halfD: number;
  /** Altura exata do tampo superior quando scaleMultiplier = 1 (escala proporcionalmente). */
  surfaceTopY: number;
  /** Camada hierárquica de empilhamento (0 = mesas/móveis grandes, 1 = caixotes/barris/baús). */
  tier: 0 | 1;
}

const supportSurfaceCache = new WeakMap<MiniatureData, SupportSurfaceSpec | null>();
const stackableTierCache = new WeakMap<MiniatureData, 1 | 2 | null>();

/**
 * Identifica se um objeto de cenário possui superfície plana superior onde
 * outros itens/objetos podem ser colocados em cima (mesas, bancadas, barris,
 * caixotes, armários, pedestais, barracas, bancos, baús, camas).
 */
export function getSupportSurfaceSpec(mini: MiniatureData): SupportSurfaceSpec | null {
  if (!mini.isPropOnly) return null;
  if (supportSurfaceCache.has(mini)) {
    return supportSurfaceCache.get(mini) ?? null;
  }
  const spec = computeSupportSurfaceSpec(mini);
  supportSurfaceCache.set(mini, spec);
  return spec;
}

function computeSupportSurfaceSpec(mini: MiniatureData): SupportSurfaceSpec | null {
  const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''} ${mini.name || ''}`.toLowerCase();
  const scale = Number.isFinite(mini.scaleMultiplier) && mini.scaleMultiplier > 0 ? mini.scaleMultiplier : 1;

  // Mesas grandes de taverna (base scaleMultiplier = 1.0 -> 2.22w x 0.63h x 0.85d)
  if (/(table_large|q-tavern-table|mesa grande)/.test(sig)) {
    return { halfW: 1.08 * scale, halfD: 0.42 * scale, surfaceTopY: 0.63 * scale, tier: 0 };
  }
  // Bancada de trabalho (base scale = 0.9 -> 2.00w x 0.88h x 1.01d)
  if (/(workbench|q-home-workbench|bancada)/.test(sig)) {
    const k = scale / 0.9;
    return { halfW: 0.96 * k, halfD: 0.48 * k, surfaceTopY: 0.88 * k, tier: 0 };
  }
  // Barraca de mercado (tampo do balcão em y = 0.82, abaixo do toldo!)
  if (/(market_stall|q-tavern-stall|barraca)/.test(sig)) {
    return { halfW: 0.72 * scale, halfD: 0.34 * scale, surfaceTopY: 0.82 * scale, tier: 0 };
  }
  // Armário / guarda-roupa (base scale = 1.1 -> 1.22w x 0.89h x 0.32d)
  if (/(cabinet|q-home-cabinet|armário|armario)/.test(sig)) {
    const k = scale / 1.1;
    return { halfW: 0.58 * k, halfD: 0.22 * k, surfaceTopY: 0.89 * k, tier: 0 };
  }
  // Pedestal / altar (base scale = 1.0 -> 0.98w x 0.99h x 1.11d)
  if (/(pedestal|q-dungeon-pedestal|altar)/.test(sig)) {
    return { halfW: 0.46 * scale, halfD: 0.52 * scale, surfaceTopY: 0.99 * scale, tier: 0 };
  }
  // Banco e banqueta
  if (/(bench|q-tavern-bench|banco de taverna)/.test(sig)) {
    const k = scale / 0.9;
    return { halfW: 0.48 * k, halfD: 0.16 * k, surfaceTopY: 0.19 * k, tier: 0 };
  }
  if (/(stool|q-tavern-stool|banqueta)/.test(sig)) {
    const k = scale / 0.9;
    return { halfW: 0.22 * k, halfD: 0.22 * k, surfaceTopY: 0.52 * k, tier: 0 };
  }
  // Cama (tampo do colchão)
  if (/(props\/bed\.glb|q-home-bed)/.test(sig)) {
    const k = scale / 0.9;
    return { halfW: 0.70 * k, halfD: 0.92 * k, surfaceTopY: 0.42 * k, tier: 0 };
  }
  // Barris (base scale = 0.78 -> 0.70w x 0.90h x 0.70d)
  if (/(barrel\.glb|barrel_apples|q-tavern-barrel(?!-holder))/.test(sig)) {
    const k = scale / 0.78;
    return { halfW: 0.34 * k, halfD: 0.34 * k, surfaceTopY: 0.89 * k, tier: 1 };
  }
  // Caixotes de madeira e metal (base scale = 0.75 -> 0.80w x 0.84h x 0.83d)
  if (/(crate_wooden|q-tavern-crate-wood)/.test(sig)) {
    const k = scale / 0.75;
    return { halfW: 0.38 * k, halfD: 0.40 * k, surfaceTopY: 0.85 * k, tier: 1 };
  }
  if (/(crate_metal|q-tavern-crate-metal)/.test(sig)) {
    const k = scale / 0.75;
    return { halfW: 0.40 * k, halfD: 0.40 * k, surfaceTopY: 0.83 * k, tier: 1 };
  }
  // Baús (base scale ~0.9 -> tampo em 0.72)
  if (/(chest_gold|chest_wood|q-dungeon-chest)/.test(sig) && !mini.pickupItem) {
    const k = scale / 0.9;
    return { halfW: 0.38 * k, halfD: 0.28 * k, surfaceTopY: 0.72 * k, tier: 1 };
  }
  return null;
}

/**
 * Define a camada de empilhamento do item sendo apoiado (null = não empilha em cima de móveis).
 * - Tier 2: itens pegáveis, candelabros, canecas, cálices, poções, armas, crânios, braseiros
 * - Tier 1: caixotes, barris, baús (podem ficar sobre mesas, bancadas ou empilhados entre si!)
 */
export function getStackableItemTier(mini: MiniatureData): 1 | 2 | null {
  if (!mini.isPropOnly) return null;
  if (stackableTierCache.has(mini)) {
    return stackableTierCache.get(mini) ?? null;
  }
  const tier = computeStackableItemTier(mini);
  stackableTierCache.set(mini, tier);
  return tier;
}

function computeStackableItemTier(mini: MiniatureData): 1 | 2 | null {
  if (mini.pickupItem) return 2;

  const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''} ${mini.name || ''}`.toLowerCase();

  // Nunca empilha paredes, portas, casas, árvores, lustres, estandartes, mesas, camas, estantes ou cadeiras
  if (
    /(wall_|wall-|house_|house-|door_round|chandelier|banner|stairs|floor_|balcony|fence|arch|tree|pine|bush|rock|table_large|workbench|market_stall|cabinet|bookcase|bed\.glb|chair|bench|wagon|dummy|anvil|fireplace|statue|column|pedestal)/.test(
      sig
    )
  ) {
    return null;
  }

  // Objetos pequenos de mesa / prateleira / balcão
  if (
    /(candlestick|mug|chalice|potion|coin|skull|lantern|brazier|book|scroll|plate|food|sword|shield|bow|axe|staff|dagger|armor|kit:)/.test(
      sig
    )
  ) {
    return 2;
  }

  // Contêineres empilháveis (caixotes, barris, baús)
  if (/(crate|barrel(?!_holder)|chest)/.test(sig)) {
    return 1;
  }

  // Qualquer outro prop pequeno (footprint <= 0.5) também pode pousar sobre mesas/barris
  if ((mini.footprint || 1) <= 0.5) {
    return 2;
  }

  return null;
}

/**
 * Calcula a altura Y extra (acima do piso) caso este objeto/item esteja posicionado
 * em cima de uma mesa, bancada, barril, caixote, armário, pedestal ou outro suporte plano.
 * Suporta empilhamento recursivo (ex.: caneca em cima de caixote em cima de mesa).
 */
export function getStackedSurfaceOffsetY(
  state: Pick<RoomState, 'miniatures'>,
  mini: MiniatureData,
  x: number,
  z: number,
  depth = 0
): number {
  if (depth >= 3) return 0;
  const itemTier = getStackableItemTier(mini);
  if (itemTier === null) return 0;

  let bestTopY = 0;

  const minis = state.miniatures;
  if (!minis) return 0;

  for (const key in minis) {
    const support = minis[key];
    if (!support || support.id === mini.id || !support.isPropOnly) continue;
    if (mini.sceneId && support.sceneId && mini.sceneId !== support.sceneId) continue;

    // Rejeição rápida por distância (nenhum móvel de suporte excede ~3.2 casas de meia-largura)
    const dx = x - support.x;
    const dz = z - support.z;
    if (Math.abs(dx) > 3.2 || Math.abs(dz) > 3.2) continue;

    const spec = getSupportSurfaceSpec(support);
    if (!spec) continue;

    // Evita ciclos: Tier 2 pode subir em Tier 0 e 1; Tier 1 pode subir em Tier 0 ou em outro Tier 1 com id menor
    if (itemTier < spec.tier) continue;
    if (itemTier === spec.tier && mini.id <= support.id) continue;

    // Verifica se (x, z) está sobre o tampo superior rotacionado do suporte
    const rot = Number.isFinite(support.rotationY) ? support.rotationY : 0;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    // Transforma (dx, dz) para o espaço local do suporte (rotação inversa -rot)
    const localX = dx * cosR - dz * sinR;
    const localZ = dx * sinR + dz * cosR;

    if (Math.abs(localX) <= spec.halfW && Math.abs(localZ) <= spec.halfD) {
      const supportBaseOffset =
        spec.tier === 1
          ? getStackedSurfaceOffsetY(state, support, support.x, support.z, depth + 1)
          : 0;
      const candidateY = supportBaseOffset + spec.surfaceTopY;
      if (candidateY > bestTopY) {
        bestTopY = candidateY;
      }
    }
  }

  return bestTopY;
}
