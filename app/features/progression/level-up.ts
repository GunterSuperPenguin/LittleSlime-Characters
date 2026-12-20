import type { ConfigLevel, ConfigTrait } from "../../config/config";
import { canChooseCreationTraits, getCreationSkillBudget } from "./creation";
import type { RoundingMode } from "../../utils/math";
import { attributeDefinitions, attributeMax, allocatedSkillGroups, skillMax, type Character } from "../../models/character";

export type LevelUpChoices = Pick<Character, "level" | "attributes" | "skills" | "traitIds" | "classDevelopment">;

export function nextLevelReward(levels: readonly ConfigLevel[], level: number): ConfigLevel | undefined {
  if (levels.length) return levels.find((reward) => reward.level > level);
  return level < 999 ? {
    level: level + 1,
    statPoints: 0,
    classPoints: 0,
    abilityPoints: 0,
    traitChoices: [],
    unlocksDevelopmentLevel: null,
  } : undefined;
}

export function spentAttributePoints(base: Character["attributes"], next: Character["attributes"]): number {
  return attributeDefinitions.reduce((points, { key }) => points + next[key] - base[key], 0);
}

export function getLevelUpSkillGroups(base: LevelUpChoices, next: LevelUpChoices, roundingMode: RoundingMode) {
  return allocatedSkillGroups.map(({ attribute, skills }) => ({
    attribute,
    skills,
    earned: getCreationSkillBudget(next.attributes[attribute], skills.length, roundingMode)
      - getCreationSkillBudget(base.attributes[attribute], skills.length, roundingMode),
    spent: skills.reduce((total, { key }) => total + next.skills[key] - base.skills[key], 0),
  }));
}

export function validateLevelUpChoices(
  base: LevelUpChoices,
  next: LevelUpChoices,
  reward: ConfigLevel,
  catalog: readonly ConfigTrait[],
  roundingMode: RoundingMode,
): string | null {
  if (next.level !== reward.level) return "Доступный уровень изменился. Откройте окно повышения снова.";
  if (attributeDefinitions.some(({ key }) => !Number.isInteger(next.attributes[key])
    || next.attributes[key] < base.attributes[key] || next.attributes[key] > attributeMax)
    || spentAttributePoints(base.attributes, next.attributes) > reward.statPoints) {
    return "Распределите только очки характеристик, полученные на этом уровне.";
  }

  for (const { earned, spent, skills } of getLevelUpSkillGroups(base, next, roundingMode)) {
    if (spent > earned || skills.some(({ key }) => !Number.isInteger(next.skills[key])
      || next.skills[key] < base.skills[key] || next.skills[key] > skillMax)) {
      return "Распределите только полученные очки навыков в соответствующих группах.";
    }
  }

  const traits = catalog.filter(({ id, category }) => category !== "origin"
    && next.traitIds.includes(id) && !base.traitIds.includes(id));
  if (base.traitIds.some((id) => !next.traitIds.includes(id))
    || next.traitIds.length !== base.traitIds.length + traits.length
    || !canChooseCreationTraits(traits, reward.traitChoices)) {
    return "Выберите черты из наград этого уровня.";
  }

  if (base.classDevelopment?.some(({ branchId, rank }) => {
    const nextRank = next.classDevelopment?.find((entry) => entry.branchId === branchId)?.rank;
    return nextRank === undefined || nextRank < rank;
  })) {
    return "При повышении уровня нельзя убрать уже изученные ранги класса.";
  }
  return null;
}
