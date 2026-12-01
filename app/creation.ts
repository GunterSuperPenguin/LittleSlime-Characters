import type { BonusRule } from "./bonuses";
import { calculateCharacterRules } from "./character-rules";
import { findConfigIdentity, getClassDevelopmentTiers, type ConfigIdentity, type ConfigLevel, type ConfigTrait, type ConfigTraitChoice } from "./config";
import { DEFAULT_ROUNDING_MODE, Multiply, type RoundingMode } from "./math";
import { ATTRIBUTES, ITEM_QUALITIES, SKILL_GROUPS, type Character } from "./model";
import { traitBlock } from "./traits";

export const ATTRIBUTE_CREATION_MIN = 4;
export const ATTRIBUTE_CREATION_MAX = 16;
export const SKILL_CREATION_MIN = 3;
export const SKILL_CREATION_MAX = 20;
export const STARTING_ITEM_MAX_QUALITY = "Poor";

const fallbackLevels: readonly ConfigLevel[] = [{
  level: 1,
  statPoints: 66,
  classPoints: 0,
  abilityPoints: 0,
  traitChoices: [{ count: 1, categories: ["origin"] }],
  unlocksDevelopmentLevel: null,
}];

export function getCreationLevels(levels: readonly ConfigLevel[]): readonly ConfigLevel[] {
  return levels.length ? levels : fallbackLevels;
}

export function createInitialCreationScores(): Pick<Character, "attributes" | "skills"> {
  return {
    attributes: Object.fromEntries(ATTRIBUTES.map(({ key }) => [key, ATTRIBUTE_CREATION_MIN])) as Character["attributes"],
    skills: Object.fromEntries(SKILL_GROUPS.flatMap(({ skills }) => skills.map(({ key }) => [key, SKILL_CREATION_MIN]))) as Character["skills"],
  };
}

export function getCreationProgression(levels: readonly ConfigLevel[], level: number) {
  const progression = {
    statPoints: 0,
    classPoints: 0,
    abilityPoints: 0,
    traitChoices: [] as ConfigTraitChoice[],
    developmentLevel: null as number | null,
  };
  for (const reward of getCreationLevels(levels)) {
    if (reward.level > level) continue;
    progression.statPoints += reward.statPoints;
    progression.classPoints += reward.classPoints;
    progression.abilityPoints += reward.abilityPoints;
    progression.traitChoices.push(...reward.traitChoices);
    if (reward.unlocksDevelopmentLevel !== null) {
      progression.developmentLevel = Math.max(progression.developmentLevel ?? 0, reward.unlocksDevelopmentLevel);
    }
  }
  return progression;
}

export function getCreationClassRankLimit(levels: readonly ConfigLevel[], level: number): number {
  const firstUnlock = getCreationLevels(levels).find(({ unlocksDevelopmentLevel }) => unlocksDevelopmentLevel !== null);
  return getCreationProgression(levels, level).developmentLevel
    ?? (firstUnlock?.unlocksDevelopmentLevel != null ? firstUnlock.unlocksDevelopmentLevel - 1 : Infinity);
}

export function validateCreationDevelopment(
  character: Pick<Character, "level" | "classDevelopment">,
  characterClass: ConfigIdentity | undefined,
  levels: readonly ConfigLevel[],
  { required = true, previous }: { required?: boolean; previous?: Character["classDevelopment"] } = {},
): string | null {
  const development = character.classDevelopment ?? [];
  const { classPoints } = getCreationProgression(levels, character.level);
  if (!development.length) {
    if (!required || !classPoints) return null;
    return characterClass?.branches.length
      ? "Выберите путь развития класса."
      : "Для этого класса не настроены пути развития.";
  }
  const rankLimit = getCreationClassRankLimit(levels, character.level);
  const branches = new Set<string>();
  for (const { branchId, rank } of development) {
    const branch = characterClass?.branches.find(({ id }) => id === branchId);
    const previousRank = previous?.find((entry) => entry.branchId === branchId)?.rank ?? 0;
    if (branches.has(branchId) || !branch?.tiers.some((tier) => tier.rank === rank) || rank > Math.max(rankLimit, previousRank)) {
      return "Выберите доступные ранги развития вашего класса.";
    }
    branches.add(branchId);
  }
  return getClassDevelopmentTiers(characterClass, development).length > classPoints
    ? "Недостаточно очков класса для выбранного развития."
    : null;
}

export function getCreationSkillBudget(attributePoints: number, skillCount: number, mode: RoundingMode = DEFAULT_ROUNDING_MODE): number {
  const budget = Multiply(attributePoints * skillCount, 0.6, mode);
  return Math.max(SKILL_CREATION_MIN * skillCount, budget);
}

export function getCreationTraitChoices(levels: readonly ConfigLevel[], level: number): ConfigTraitChoice[] {
  return getCreationProgression(levels, level).traitChoices.flatMap(({ count, categories }) => {
    const eligible = categories.filter((category) => category !== "origin");
    return eligible.length ? [{ count, categories: eligible }] : [];
  });
}

export function canChooseCreationTraits(traits: readonly ConfigTrait[], choices: readonly ConfigTraitChoice[]): boolean {
  const slots = choices.flatMap(({ categories, count }) => Array.from({ length: Math.min(count, traits.length) }, () => categories));
  const assigned: (ConfigTrait | undefined)[] = slots.map(() => undefined);

  function match(trait: ConfigTrait, visited: Set<number>): boolean {
    return slots.some((categories, index) => {
      if (!categories.includes(trait.category) || visited.has(index)) return false;
      visited.add(index);
      const previous = assigned[index];
      if (previous && !match(previous, visited)) return false;
      assigned[index] = trait;
      return true;
    });
  }

  return traits.every((trait) => match(trait, new Set()));
}

export function validateCreationScores(character: Pick<Character, "attributes" | "skills">, statPoints: number, mode: RoundingMode = DEFAULT_ROUNDING_MODE): string | null {
  let spent = 0;
  for (const { key, label } of ATTRIBUTES) {
    const value = character.attributes[key];
    if (!Number.isInteger(value) || value < ATTRIBUTE_CREATION_MIN || value > ATTRIBUTE_CREATION_MAX) {
      return `Характеристика «${label}» должна быть от ${ATTRIBUTE_CREATION_MIN} до ${ATTRIBUTE_CREATION_MAX}.`;
    }
    spent += value;
  }
  if (spent > statPoints) return `Можно распределить не больше ${statPoints} очков характеристик.`;

  for (const { attribute, skills } of SKILL_GROUPS) {
    let groupSpent = 0;
    for (const { key, label } of skills) {
      const value = character.skills[key];
      if (!Number.isInteger(value) || value < SKILL_CREATION_MIN || value > SKILL_CREATION_MAX) {
        return `Навык «${label}» должен быть от ${SKILL_CREATION_MIN} до ${SKILL_CREATION_MAX}.`;
      }
      groupSpent += value;
    }
    const budget = getCreationSkillBudget(character.attributes[attribute], skills.length, mode);
    if (groupSpent > budget) {
      const label = ATTRIBUTES.find(({ key }) => key === attribute)?.label;
      return `На навыки группы «${label}» можно распределить не больше ${budget} очков.`;
    }
  }
  return null;
}

export function canStartWithQuality(quality: string): boolean {
  const rank = ITEM_QUALITIES.indexOf(quality);
  return rank >= 0 && rank <= ITEM_QUALITIES.indexOf(STARTING_ITEM_MAX_QUALITY);
}

export function validateCreation(character: Character, config: {
  levels: readonly ConfigLevel[];
  traits: readonly ConfigTrait[];
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
  bonuses: readonly BonusRule[];
}, mode: RoundingMode = DEFAULT_ROUNDING_MODE): string | null {
  if (!getCreationLevels(config.levels).some(({ level }) => level === character.level)) {
    return "Выберите уровень из конфигурации системы.";
  }
  const race = findConfigIdentity(config.races, character.ancestry);
  if ((character.ancestry || config.races.length) && !race) return "Выберите расу из конфигурации системы.";
  const characterClass = findConfigIdentity(config.classes, character.characterClass);
  if ((character.characterClass || config.classes.length) && !characterClass) return "Выберите класс из конфигурации системы.";

  const developmentError = validateCreationDevelopment(character, characterClass, config.levels);
  if (developmentError) return developmentError;

  const origins = config.traits.filter(({ category }) => category === "origin");
  const background = origins.find(({ id }) => id === character.backstoryId);
  if ((character.backstoryId || origins.length) && !background) return "Выберите происхождение из конфигурации системы.";

  const progression = getCreationProgression(config.levels, character.level);
  const scoreError = validateCreationScores(character, progression.statPoints, mode);
  if (scoreError) return scoreError;

  const traitById = new Map(config.traits.filter(({ category }) => category !== "origin").map((trait) => [trait.id, trait]));
  const chosen: ConfigTrait[] = [];
  for (const id of character.traitIds) {
    const trait = traitById.get(id);
    if (!trait || chosen.includes(trait)) return "Выберите доступные черты из конфигурации системы.";
    chosen.push(trait);
  }
  const choices = getCreationTraitChoices(config.levels, character.level);
  if (!canChooseCreationTraits(chosen, choices)) return "Выбрано больше черт, чем разрешено на этом уровне.";

  if (background || chosen.length) {
    const { scores } = calculateCharacterRules({ ...character, inventory: [] }, race, characterClass, config.bonuses, mode);
    for (const trait of background ? [background, ...chosen] : chosen) {
      const reason = traitBlock(character, trait, config.traits, scores);
      if (reason) return `${trait.name}: ${reason}`;
    }
  }

  if (character.inventory.some(({ quality }) => !canStartWithQuality(quality))) {
    return "Качество стартовых предметов не может быть выше плохого.";
  }
  return null;
}
