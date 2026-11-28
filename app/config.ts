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
  tiers: { rank: number; abilities: ConfigAbility[] }[];
}

export interface ConfigIdentity {
  id: string;
  name: string;
  aliases: string[];
  abilities: ConfigAbility[];
  branches: ConfigBranch[];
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
