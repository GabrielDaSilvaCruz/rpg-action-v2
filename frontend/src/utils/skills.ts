import type { AdventureProgress } from '../types/vtt';

export type SkillKey =
  | 'fishing'
  | 'mining'
  | 'foraging'
  | 'crafting'
  | 'hunting'
  | 'persuasion';

export interface SkillDefinition {
  key: SkillKey;
  xpField: keyof Pick<
    AdventureProgress,
    'fishingXp' | 'miningXp' | 'foragingXp' | 'craftingXp' | 'huntingXp' | 'persuasionXp'
  >;
  name: string;
  accent: string;
  icon: string;
  perkSummary: (level: number) => string;
}

export const SKILL_DEFINITIONS: readonly SkillDefinition[] = [
  {
    key: 'hunting',
    xpField: 'huntingXp',
    name: 'Caça & Arqueria',
    accent: '#f59e0b',
    icon: '🏹',
    perkSummary: (lvl) =>
      lvl >= 5
        ? `Caçador experiente · +${(lvl - 1) * 4}% precisão e rendimento na caça`
        : 'Abata aves, peixes e criaturas para subir de nível',
  },
  {
    key: 'fishing',
    xpField: 'fishingXp',
    name: 'Pescaria',
    accent: '#38bdf8',
    icon: '🎣',
    perkSummary: (lvl) =>
      lvl >= 4
        ? 'Desbloqueia peixes raros (Truta Dourada, Salmão Ancestral e espécies exóticas)'
        : 'Pesque nos píeres e margens para atrair peixes mais valiosos',
  },
  {
    key: 'mining',
    xpField: 'miningXp',
    name: 'Mineração',
    accent: '#94a3b8',
    icon: '⛏️',
    perkSummary: (lvl) =>
      lvl >= 3
        ? `Golpes mais firmes · extração aprimorada (+${(lvl - 1) * 5}% chance de minério extra)`
        : 'Quebre veios de ferro e rochas para extrair minérios',
  },
  {
    key: 'crafting',
    xpField: 'craftingXp',
    name: 'Forja & Ofício',
    accent: '#fb923c',
    icon: '⚒️',
    perkSummary: (lvl) =>
      lvl >= 3
        ? 'Domínio da bigorna e fogueira para forjar armaduras e refeições nutritivas'
        : 'Forje armaduras, flechas e asse alimentos na fogueira',
  },
  {
    key: 'foraging',
    xpField: 'foragingXp',
    name: 'Coleta & Natureza',
    accent: '#34d399',
    icon: '🌿',
    perkSummary: (lvl) =>
      lvl >= 3
        ? 'Olhar atento para frutos silvestres, ervas e recursos naturais'
        : 'Colha frutos e recursos pelos pomares e bosques',
  },
  {
    key: 'persuasion',
    xpField: 'persuasionXp',
    name: 'Persuasão',
    accent: '#c084fc',
    icon: '🗣️',
    perkSummary: (lvl) =>
      lvl >= 3
        ? `Carisma elevado · melhores preços e confiança dos NPCs (+${(lvl - 1) * 3}%)`
        : 'Converse, negocie e ajude moradores para ganhar respeito',
  },
];

export const MAX_SKILL_LEVEL = 50;

/**
 * Curva de XP inspirada em RuneScape / Skyrim:
 * Nível 1 = 0 XP, Nível 2 = 30 XP, Nível 3 = 75 XP, Nível 4 = 135 XP, Nível 5 = 210 XP...
 * Sobe rápido nos primeiros minutos (sensação viciante de progresso) e escala de forma saudável.
 */
export function xpForSkillLevel(level: number): number {
  const clamped = Math.max(1, Math.min(MAX_SKILL_LEVEL, Math.floor(level)));
  if (clamped <= 1) return 0;
  // Soma progressiva: sum_{k=1..level-1} (15 + 15 * k) = 15 * (level - 1) * (level + 2) / 2
  return Math.round((15 * (clamped - 1) * (clamped + 2)) / 2);
}

export interface SkillStatus {
  key: SkillKey;
  name: string;
  accent: string;
  icon: string;
  xp: number;
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressRatio: number; // 0..1
  rankTitle: string;
  perkText: string;
}

export function skillRankTitle(level: number): string {
  if (level >= 35) return 'Lendário';
  if (level >= 20) return 'Mestre';
  if (level >= 10) return 'Veterano';
  if (level >= 5) return 'Aventureiro';
  if (level >= 2) return 'Iniciado';
  return 'Novato';
}

export function getSkillLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Number.isFinite(xp) ? xp : 0);
  let level = 1;
  while (level < MAX_SKILL_LEVEL && safeXp >= xpForSkillLevel(level + 1)) {
    level += 1;
  }
  return level;
}

export function getSkillStatuses(progress?: AdventureProgress | null): SkillStatus[] {
  return SKILL_DEFINITIONS.map((def) => {
    const xp = Math.max(0, Number(progress?.[def.xpField]) || 0);
    const level = getSkillLevelFromXp(xp);
    const currentLevelXp = xpForSkillLevel(level);
    const nextLevelXp = level >= MAX_SKILL_LEVEL ? currentLevelXp : xpForSkillLevel(level + 1);
    const span = Math.max(1, nextLevelXp - currentLevelXp);
    const progressRatio =
      level >= MAX_SKILL_LEVEL ? 1 : Math.max(0, Math.min(1, (xp - currentLevelXp) / span));
    return {
      key: def.key,
      name: def.name,
      accent: def.accent,
      icon: def.icon,
      xp,
      level,
      currentLevelXp,
      nextLevelXp,
      progressRatio,
      rankTitle: skillRankTitle(level),
      perkText: def.perkSummary(level),
    };
  });
}

export function getTotalSkillLevel(progress?: AdventureProgress | null): number {
  return getSkillStatuses(progress).reduce((sum, s) => sum + s.level, 0);
}

export interface SkillLevelUpEvent {
  key: SkillKey;
  name: string;
  icon: string;
  accent: string;
  previousLevel: number;
  newLevel: number;
  rankTitle: string;
}

export function detectSkillLevelUps(
  prev?: AdventureProgress | null,
  next?: AdventureProgress | null
): SkillLevelUpEvent[] {
  if (!next) return [];
  const events: SkillLevelUpEvent[] = [];
  for (const def of SKILL_DEFINITIONS) {
    const prevXp = Math.max(0, Number(prev?.[def.xpField]) || 0);
    const nextXp = Math.max(0, Number(next?.[def.xpField]) || 0);
    if (nextXp <= prevXp) continue;
    const prevLvl = getSkillLevelFromXp(prevXp);
    const nextLvl = getSkillLevelFromXp(nextXp);
    if (nextLvl > prevLvl) {
      events.push({
        key: def.key,
        name: def.name,
        icon: def.icon,
        accent: def.accent,
        previousLevel: prevLvl,
        newLevel: nextLvl,
        rankTitle: skillRankTitle(nextLvl),
      });
    }
  }
  return events;
}
