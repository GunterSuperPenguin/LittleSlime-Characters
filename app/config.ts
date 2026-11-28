export const CONFIG_FILE_NAMES = [
  "casts.json", "Casts", "Class.json", "Race.json", "Effects.json", "TypesDamage.json", "urls.json",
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
