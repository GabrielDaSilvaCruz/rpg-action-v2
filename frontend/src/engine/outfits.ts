import type { ModularEquipmentConfig } from '../types/vtt';

// These sets only change clothing. Hair, weapons, headgear, cape and physique
// stay with the character. Skirts use the same thigh weights as the tabard.
const light: ModularEquipmentConfig = {
  torso: 'short', legs: 'short', arms: 'none', boots: 'ranger', belts: false,
  bracers: true, kneepads: false, metallicArmor: false, skirt: 'none', bodice: 'lace',
};

export const summerOutfits = [
  { id: 'jade', name: 'Jade', detail: 'Top e short', patch: {
    ...light, tunicTint: '#157764', legTint: '#482a25', armorTint: '#b97435',
  }},
  { id: 'rose', name: 'Rosa brava', detail: 'Faixa e saia', patch: {
    ...light, bodice: 'wrap', skirt: 'crimson', tunicTint: '#a22146', legTint: '#38182b', armorTint: '#c5863d',
  }},
  { id: 'moon', name: 'Luar', detail: 'Colete e saia', patch: {
    ...light, bodice: 'vest', skirt: 'frost', tunicTint: '#3a468c', legTint: '#202442', armorTint: '#9cbdd1',
    metallicArmor: true,
  }},
  { id: 'ember', name: 'Brasa', detail: 'Faixa e short', patch: {
    ...light, bodice: 'wrap', tunicTint: '#b85820', legTint: '#3b2534', armorTint: '#a36741', boots: 'peasant',
  }},
] satisfies { id: string; name: string; detail: string; patch: ModularEquipmentConfig }[];

export function canWearOutfit(race: ModularEquipmentConfig['race'], patch: ModularEquipmentConfig) {
  return race?.endsWith('_female') || (patch.torso !== 'short' && patch.legs !== 'short');
}
