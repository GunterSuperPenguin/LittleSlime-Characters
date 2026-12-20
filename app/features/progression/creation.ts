import type { BonusRule } from "../character/bonus-rules";
import { calculateCharacterRules } from "../character/character-rules";
import {
  findConfigIdentity,
  getClassDevelopmentTiers,
  type ConfigIdentity,
  type ConfigLevel,
  type ConfigTrait,
  type ConfigTraitChoice,
} from "../../config/config";
import { defaultRoundingMode, multiply, type RoundingMode } from "../../utils/math";
import {
  allocatedSkillGroups, attributeDefinitions, attributeMax, attributeMin, skillGroups, skillMax, skillMin, type Character,
} from "../../models/character";
import { itemQualities } from "../../models/inventory";
import { traitBlock } from "../character/traits";

export const startingItemMaxQuality = "Poor";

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
    attributes: Object.fromEntries(attributeDefinitions.map(({ key }) => [key, attributeMin])) as Character["attributes"],
    skills: Object.fromEntries(skillGroups.flatMap(({ skills }) => skills.map(({ key }) => [key, key === "athletics" ? attributeMin : skillMin]))) as Character["skills"],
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

export function getCreationSkillBudget(attributePoints: number, skillCount: number, mode: RoundingMode = defaultRoundingMode): number {
  const budget = multiply(attributePoints * skillCount, 0.6, mode);
  return Math.max(skillMin * skillCount, budget);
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

type CreationScores = Pick<Character, "level" | "attributes" | "skills">;

export function getCreationAllocation(character: CreationScores, levels: readonly ConfigLevel[], mode: RoundingMode) {
  const { level, attributes, skills } = character;
  const starting = getCreationProgression(levels, 1).statPoints;
  const earned = getCreationProgression(levels, level).statPoints - starting;
  const spent = attributeDefinitions.reduce((total, { key }) => total + attributes[key], 0);
  // Level 2 retains free allocation. Above it, only level rewards extend the starting pool.
  const budgeted = level !== 2;
  const groups = allocatedSkillGroups.map(({ attribute, skills: fields }) => ({
    attribute,
    fields,
    spent: fields.reduce((total, { key }) => total + skills[key], 0),
    // Level-up grants are differences of rounded group budgets. Their sum gives this final budget.
    budget: budgeted ? getCreationSkillBudget(attributes[attribute], fields.length, mode) : undefined,
  }));
  return {
    starting, earned, spent, groups,
    budget: budgeted ? starting + earned : undefined,
  };
}

export function validateCreationScores(character: CreationScores, levels: readonly ConfigLevel[], mode: RoundingMode = defaultRoundingMode): string | null {
  for (const { key, label } of attributeDefinitions) {
    const value = character.attributes[key];
    if (!Number.isInteger(value) || value < attributeMin || value > attributeMax) {
      return `Характеристика «${label}» должна быть от ${attributeMin} до ${attributeMax}.`;
    }
  }
  const allocation = getCreationAllocation(character, levels, mode);
  if (allocation.budget !== undefined && allocation.spent > allocation.budget) {
    return `Можно распределить не больше ${allocation.budget} очков характеристик.`;
  }
  for (const { attribute, fields, spent, budget } of allocation.groups) {
    for (const { key, label } of fields) {
      const value = character.skills[key];
      if (!Number.isInteger(value) || value < skillMin || value > skillMax) {
        return `Навык «${label}» должен быть от ${skillMin} до ${skillMax}.`;
      }
    }
    if (budget !== undefined && spent > budget) {
      const label = attributeDefinitions.find(({ key }) => key === attribute)?.label;
      return `На навыки группы «${label}» можно распределить не больше ${budget} очков.`;
    }
  }
  return null;
}

export function canStartWithQuality(quality: string): boolean {
  const rank = itemQualities.indexOf(quality);
  return rank >= 0 && rank <= itemQualities.indexOf(startingItemMaxQuality);
}

export function validateCreation(character: Character, config: {
  levels: readonly ConfigLevel[];
  traits: readonly ConfigTrait[];
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
  bonuses: readonly BonusRule[];
}, mode: RoundingMode = defaultRoundingMode): string | null {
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

  const scoreError = validateCreationScores(character, config.levels, mode);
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
