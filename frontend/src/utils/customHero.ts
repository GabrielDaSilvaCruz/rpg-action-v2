import type { MiniatureData, ModularEquipmentConfig } from '../types/vtt';
import { lineageOf } from '../engine/heroLineages';
import { getRaceUrl } from '../engine/modularCharacter';
import { cloneSheet, HERO_SHEET_TEMPLATES } from './sheetTemplates';

export const CUSTOM_HERO_TEMPLATE = 'hero-custom';

export function createCustomHero(
  equipment: ModularEquipmentConfig,
  options: {
    name: string;
    templateId: string;
    ownerName: string;
    ownerUid?: string;
    color: string;
    count: number;
  },
): MiniatureData {
  const template = HERO_SHEET_TEMPLATES.find(t => t.id === options.templateId)
    ?? HERO_SHEET_TEMPLATES.find(t => t.id === CUSTOM_HERO_TEMPLATE)!;
  const lineage = lineageOf(equipment.race);
  const race = lineage.names[equipment.race?.endsWith('_female') ? 1 : 0];
  // getRandomValues também funciona ao acessar a mesa por HTTP na rede local.
  const id = Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(16).padStart(8, '0')).join('');
  return {
    id: 'mini-' + id,
    name: options.name.trim().slice(0, 32) || template.sheet.classOrRole,
    ownerName: options.ownerName,
    ownerUid: options.ownerUid,
    format: 'glb',
    remoteUrl: getRaceUrl(equipment.race),
    assetName: race + ' (Modular)',
    modularEquipment: { ...equipment },
    x: 6 + options.count % 5,
    z: Math.min(14, 10 + Math.floor(options.count / 5)),
    rotationY: 0,
    footprint: 1,
    scaleMultiplier: 1,
    fixZUp: false,
    showBase: true,
    baseStyle: 'rune',
    color: options.color,
    finish: 'original',
    hp: template.suggestedHp,
    maxHp: template.suggestedHp,
    isPropOnly: false,
    autoRig: false,
    inventory: [],
    gold: 0,
    sheet: { ...cloneSheet(template.sheet), raceOrType: race },
  };
}
