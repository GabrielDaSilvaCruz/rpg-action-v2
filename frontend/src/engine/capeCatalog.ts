import type { ModularEquipmentConfig, Regalia } from '../types/vtt';

export const capes = {
  sun:      { name: 'Solar',     length: 1.12, cloth: 0x13636c, lining: 0x19293d, metal: 0xffbf49, stone: 0x40ffdd },
  skull:    { name: 'Cripta',    length: 0.87, cloth: 0x593050, lining: 0x24182d, metal: 0xead2a5, stone: 0x40ffb8 },
  frost:    { name: 'Boreal',    length: 1.12, cloth: 0x393c84, lining: 0x1d203e, metal: 0xbdeaff, stone: 0xc297ff },
  astral:   { name: 'Astral',    length: 1.18, cloth: 0x244e93, lining: 0x151d42, metal: 0xf2bd67, stone: 0x5cfaff },
  crimson:  { name: 'Carmesim',  length: 1.03, cloth: 0xab1737, lining: 0x46132c, metal: 0xffbb56, stone: 0xff4874 },
  bone:     { name: 'Osso',      length: 0.77, cloth: 0x174844, lining: 0x16142b, metal: 0xdbc699, stone: 0x43ffbc },
  obsidian: { name: 'Obsidiana', length: 0.69, cloth: 0x373451, lining: 0x151224, metal: 0x9394bd, stone: 0xd875ff },
  eclipse:  { name: 'Eclipse',   length: 0.95, cloth: 0x513042, lining: 0x211d29, metal: 0xcd905e, stone: 0xff662d },
} satisfies Record<Regalia, { name: string; length: number; cloth: number; lining: number; metal: number; stone: number }>;

export const capeStyles = Object.keys(capes) as Regalia[];

// Antes da separação só estas três armaduras tinham capa embutida.
export function capeOf(config?: ModularEquipmentConfig | null): Regalia | 'none' {
  const style = config?.regalia;
  const cape = config?.capeStyle ?? (style === 'sun' || style === 'skull' || style === 'frost' ? style : 'none');
  return Object.hasOwn(capes, cape) ? cape : 'none';
}

export function equipOutfit(current: ModularEquipmentConfig, patch: Partial<ModularEquipmentConfig>): ModularEquipmentConfig {
  return {
    ...current, capeStyle: capeOf(current), ...patch,
    ...(patch.regalia ? { pauldrons: false, scarfTint: '' } : {}),
    ...(patch.adornment && patch.adornment !== 'none' ? { hood: false } : {}),
  };
}
