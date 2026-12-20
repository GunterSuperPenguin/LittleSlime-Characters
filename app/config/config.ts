import { add, calculationPrecision, defaultRoundingMode, divide, multiply, type RoundingMode } from "../utils/math";
import { inventoryCatalogFiles } from "../features/inventory/inventory-config";
import { scoreMax, type AttributeKey, type Character, type SkillKey } from "../models/character";

export const configFileNames = [
  "casts.json",
  "Casts",
  "Class.json",
  "Race.json",
  "Effects.json",
  "TypesDamage.json",
  "damage-rules.json",
  "urls.json",
  "main.json",
  "traits.json",
  "bonus.json",
  "item-categories.json",
  "armor-types.json",
  "alchemy-abilities.json",
  "levels.json",
  "buffs.json",
  ...inventoryCatalogFiles,
] as const;

export type ConfigFileName = (typeof configFileNames)[number];

export type ConfigFiles = Partial<Record<ConfigFileName, string>>;

export function getConfigFileName(name: string): ConfigFileName | undefined {
  return configFileNames.find(
    (filename) => filename.toLowerCase() === name.toLowerCase()
  );
}

export interface ConfigAbility {
  name: string;
  description: string;
}

export interface ConfigBranch {
  id: string;
  legacyRankOffset?: 1;
  name: string;
  tiers: { rank: number; abilities: ConfigAbility[]; spellSlots: number; statModifiers: ScoreModifiers }[];
}

export type ScoreKey = AttributeKey | SkillKey;
type ScoreModifier = { value: number; roll: number };
export type ScoreModifiers = Partial<Record<ScoreKey, ScoreModifier>>;

export type CharacterScore = {
  base: number;
  value: number;
  rollBonus: number;
  rollOverride?: number;
  sources: (ScoreModifier & {
    kind: "race" | "class" | "bonus" | "item" | "effect";
    name: string;
    setRoll?: number;
  })[];
};
export type CharacterScores = Record<ScoreKey, CharacterScore>;

export interface ConfigRaceMovement {
  baseStickLength: number | null;
  stickLengthMultiplier: number;
  actions: number | null;
  counteraction: number | null;
}

export interface ConfigIdentity {
  id: string;
  name: string;
  description?: string;
  sourceUrl?: string;
  aliases: string[];
  abilities: ConfigAbility[];
  branches: ConfigBranch[];
  spellSlots: number;
  magicBulletModifier: number;
  healthMultiplier: number;
  statModifiers: ScoreModifiers;
  kdBonus?: number;
  physicalDamageMultiplier?: number;
  magicalDamageMultiplier?: number;
  carryWeightBonus?: number;
  carryWeightMultiplier?: number;
  movement?: ConfigRaceMovement;
}

export function getClassDevelopmentTiers(characterClass: ConfigIdentity | undefined, development: Character["classDevelopment"]) {
  return (characterClass?.branches ?? []).flatMap((branch) => {
    const rank = development?.find(({ branchId }) => branchId === branch.id)?.rank;
    return rank === undefined ? [] : branch.tiers.filter((tier) => tier.rank <= rank).map((tier) => ({ branch, tier }));
  });
}

export interface ReferenceBook {
  name: string;
  url: string;
}

export function normalizeConfigIdentity(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");
}

export function findConfigIdentity(
  identities: readonly ConfigIdentity[],
  value: string
): ConfigIdentity | undefined {
  const query = normalizeConfigIdentity(value);
  if (!query) return undefined;
  return (
    identities.find(({ name }) => normalizeConfigIdentity(name) === query) ??
    identities.find(({ aliases }) =>
      aliases.some((alias) => normalizeConfigIdentity(alias) === query)
    )
  );
}

// Only changes to the Strength value carry over. Athletics has its own roll modifiers.
export function finalizeScores(scores: CharacterScores, previousStrength: number) {
  scores.strength.value = Math.min(scoreMax, scores.strength.value);
  const delta = scores.strength.value - previousStrength;
  if (delta) {
    scores.athletics.value += delta;
    scores.athletics.sources.push({ kind: "bonus", name: "Сила", value: delta, roll: 0 });
  }
  for (const score of Object.values(scores)) score.value = Math.min(scoreMax, score.value);
}

export function calculateCharacterScores(
  character: Character,
  race: ConfigIdentity | undefined,
  characterClass: ConfigIdentity | undefined
): CharacterScores {
  const identities = [
    { kind: "race", identity: race },
    { kind: "class", identity: characterClass },
  ] as const;
  const development = getClassDevelopmentTiers(characterClass, character.classDevelopment);
  const baseScores = { ...character.attributes, ...character.skills, athletics: character.attributes.strength };

  const scores = Object.fromEntries(
    Object.entries(baseScores).map(([key, base]) => {
      const sources = identities.flatMap(({ kind, identity }) => {
        const modifier = identity?.statModifiers[key as ScoreKey];
        return identity &&
          modifier &&
          (modifier.value !== 0 || modifier.roll !== 0)
          ? [{ kind, name: identity.name, ...modifier }]
          : [];
      });
      for (const { branch, tier } of development) {
        const modifier = tier.statModifiers[key as ScoreKey];
        if (modifier && (modifier.value !== 0 || modifier.roll !== 0)) {
          sources.push({ kind: "class", name: branch.name, ...modifier });
        }
      }
      const value = sources.reduce(
        (total, modifier) => total + modifier.value,
        base
      );
      const rollBonus = sources.reduce(
        (total, modifier) => total + modifier.roll,
        0
      );
      return [key, { base, value, rollBonus, sources }];
    })
  ) as CharacterScores;
  finalizeScores(scores, character.attributes.strength);
  return scores;
}

export function calculateMaxHealth(
  constitution: number,
  level: number,
  healthMultiplier: number,
  roundingMode: RoundingMode = defaultRoundingMode
): number {
  const rawHealth = multiply(Math.max(0, constitution), 10, defaultRoundingMode, calculationPrecision);
  const baseHealth = multiply(
    rawHealth,
    healthMultiplier,
    defaultRoundingMode,
    calculationPrecision
  );

  const tenPercentOfBase = divide(
    baseHealth,
    10,
    defaultRoundingMode,
    calculationPrecision
  );

  const effectiveLevels = Math.max(0, level - 1);
  const totalLevelBonus = multiply(
    tenPercentOfBase,
    effectiveLevels,
    defaultRoundingMode,
    calculationPrecision
  );

  const maximum = add(baseHealth, totalLevelBonus, roundingMode);

  // console.log("calculateMaxHealth debug:", {
  //   constitution,
  //   level,
  //   healthMultiplier,
  //   baseHealth,
  //   tenPercentOfBase,
  //   totalLevelBonus,
  //   maximum,
  // });

  return Number.isFinite(maximum) ? maximum : add(baseHealth, 0, roundingMode);
}

export interface ConfigSummary {
  id: string;
  name: string;
  author: string;
  githubUrl?: string;
  files: ConfigFileName[];
  castCount: number;
  classesCount: number;
  racesCount: number;
  effectsCount: number;
  damageTypesCount: number;
  ruleLinksCount: number;
  bonusCount: number;
}

export interface ConfigTrait {
  id: string;
  name: string;
  category: string;
  description: string;
  prerequisites: string;
}

export interface ConfigTraitChoice {
  count: number;
  categories: string[];
}

export interface ConfigLevel {
  level: number;
  statPoints: number;
  classPoints: number;
  abilityPoints: number;
  traitChoices: ConfigTraitChoice[];
  unlocksDevelopmentLevel: number | null;
}
