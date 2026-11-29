import { Add, CALCULATION_PRECISION, DEFAULT_ROUNDING_MODE, Divide, Multiply, type RoundingMode } from "./math";

export const CONFIG_FILE_NAMES = [
  "casts.json", "Casts", "Class.json", "Race.json", "Effects.json", "TypesDamage.json", "urls.json", "main.json", "traits.json",
] as const;

export type ConfigFileName = (typeof CONFIG_FILE_NAMES)[number];

export function getConfigFileName(name: string): ConfigFileName | undefined {
  return CONFIG_FILE_NAMES.find((filename) => filename.toLowerCase() === name.toLowerCase());
}

export interface ConfigAbility {
  name: string;
  description: string;
}

export interface ConfigBranch {
  id: string;
  name: string;
  tiers: { rank: number; abilities: ConfigAbility[]; spellSlots: number }[];
}

export interface ConfigIdentity {
  id: string;
  name: string;
  aliases: string[];
  abilities: ConfigAbility[];
  branches: ConfigBranch[];
  spellSlots: number;
  healthMultiplier: number;
}

export interface ReferenceBook {
  name: string;
  url: string;
}

export function normalizeConfigIdentity(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, "-");
}

export function findConfigIdentity(identities: readonly ConfigIdentity[], value: string): ConfigIdentity | undefined {
  const query = normalizeConfigIdentity(value);
  if (!query) return undefined;
  return identities.find(({ name }) => normalizeConfigIdentity(name) === query)
    ?? identities.find(({ aliases }) => aliases.some((alias) => normalizeConfigIdentity(alias) === query));
}

export function getSpellSlots(classes: readonly ConfigIdentity[], value: string): number {
  return findConfigIdentity(classes, value)?.spellSlots ?? 0;
}

export function calculateMaxHealth(
  constitution: number,
  level: number,
  classes: readonly ConfigIdentity[],
  className: string,
  roundingMode: RoundingMode = DEFAULT_ROUNDING_MODE,
): number {
  const levelBonus = Divide(level, 10, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION);
  const levelFactor = Add(1, levelBonus, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION);
  const baseHealth = Multiply(Multiply(constitution, 10), levelFactor, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION);
  const multiplier = findConfigIdentity(classes, className)?.healthMultiplier ?? 1;
  const maximum = Multiply(baseHealth, multiplier, roundingMode);
  return Number.isFinite(maximum) ? maximum : Add(baseHealth, 0, roundingMode);
}

export interface ConfigSummary {
  id: string;
  files: ConfigFileName[];
  castCount: number;
  classesCount: number;
  racesCount: number;
  effectsCount: number;
  damageTypesCount: number;
  ruleLinksCount: number;
}

export interface ConfigTrait {
  id: string;
  name: string;
  category: string;
  description: string;
  prerequisites: string;
}
