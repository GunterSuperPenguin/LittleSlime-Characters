import {
  CONFIG_FILE_NAMES, getConfigFileName,
  type ConfigAbility, type ConfigBranch, type ConfigFileName, type ConfigIdentity, type ConfigSummary,
} from "./config";
import { isRecord, parseJson, StorageError } from "./storage-json.server";

type ConfigRecord = Record<string, unknown>;
export type ConfigFiles = Partial<Record<ConfigFileName, string>>;

export interface LoadedConfig {
  summary: ConfigSummary;
  casts: ConfigRecord[];
  classes: ConfigIdentity[];
  races: ConfigIdentity[];
  classRecords: ConfigRecord[];
  raceRecords: ConfigRecord[];
  effects: ConfigRecord[];
  damageTypes: ConfigRecord[];
  ruleLinks: ConfigRecord[];
}

export const MAX_CONFIG_BYTES = 5 * 1024 * 1024;

export function collectConfigFiles(uploads: readonly { name: string; contents: string }[]): ConfigFiles {
  const files: ConfigFiles = {};
  for (const { name, contents } of uploads) {
    if (/^(license(?:\.md)?|readme\.md|database-schema\.drawio)$/i.test(name)) continue;
    const filename = getConfigFileName(name);
    if (!filename) {
      throw new StorageError(`“${name}” is not a recognized configuration file.`);
    }
    if (files[filename] !== undefined) {
      throw new StorageError(`Add only one copy of ${filename}.`);
    }
    if (Buffer.byteLength(contents, "utf8") > MAX_CONFIG_BYTES) {
      throw new StorageError(`${filename} must be 5 MiB or smaller.`, 413);
    }
    files[filename] = contents;
  }
  return files;
}

function recordsFromJson(files: ConfigFiles, filename: ConfigFileName): ConfigRecord[] {
  const contents = files[filename];
  if (contents === undefined) return [];

  const value = parseJson(contents, filename);
  if (Array.isArray(value) && value.every((record) => isRecord(record) && typeof record.name === "string" && record.name.trim())) {
    return value;
  }
  if (filename !== "casts.json" && isRecord(value)) {
    const entries = Object.entries(value);
    const valid = entries.every(([name, legacy]) => name.trim() && (filename === "urls.json"
      ? typeof legacy === "string" || isRecord(legacy)
      : Array.isArray(legacy) || isRecord(legacy)));
    if (valid) return entries.map(([name, legacy]) => ({ name, legacy }));
  }
  throw new StorageError(`${filename} must contain named records.`);
}

function legacyCasts(contents: string): ConfigRecord[] {
  return contents.replace(/^\uFEFF/, "").split(/\r?\n/).flatMap((line, index) => {
    if (!line.replaceAll("|", "").trim()) return [];

    const parts = line.split("|");
    const type = /^[123]$/.test(parts[0]) ? Number(parts.shift()) : 0;
    const [name, school, damage, level, ...description] = parts;
    if (!name?.trim() || description.length === 0) {
      throw new StorageError(`Casts has an invalid spell at line ${index + 1}.`);
    }
    return [{
      name, type, school, damage, level,
      rich_description: description.join("|").replaceAll("\\r\\n", "\n"),
    }];
  });
}

function records(value: unknown): ConfigRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function abilities(value: unknown): ConfigAbility[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (typeof entry === "string") {
      const [name, ...description] = entry.split("|");
      return name.trim() ? [{ name: name.trim(), description: description.join("|").replaceAll("\\r\\n", "\n") }] : [];
    }
    if (!isRecord(entry)) return [];
    const name = text(entry.name).trim();
    return name ? [{ name, description: text(entry.rich_description ?? entry.description) }] : [];
  });
}

function legacyBranches(value: unknown): ConfigBranch[] {
  return records(value).flatMap((group) => Object.entries(group).map(([name, branch]) => ({
    id: name,
    name,
    tiers: records(branch)
      .flatMap((tiers) => Object.entries(tiers))
      .filter(([rank]) => /^\d+$/.test(rank))
      .map(([rank, entries]) => ({
        rank: Number(rank),
        abilities: records(entries).flatMap((entry) => abilities(entry["Способности"])),
      }))
      .sort((left, right) => left.rank - right.rank),
  })));
}

function identities(entries: ConfigRecord[]): ConfigIdentity[] {
  return entries.map((entry) => {
    const name = text(entry.name);
    const oid = isRecord(entry._id) ? text(entry._id.$oid) : text(entry._id);
    const id = text(entry.slug) || oid || name;
    const legacy = records(entry.legacy);
    const branches = legacy.length > 0
      ? legacy.flatMap((record) => legacyBranches(record["Ветви"]))
      : records(entry.branches).map((branch) => ({
        id: text(branch.slug) || text(branch.name),
        name: text(branch.name),
        tiers: records(branch.tiers).flatMap((tier) => typeof tier.rank === "number"
          ? [{ rank: tier.rank, abilities: abilities(tier.abilities) }]
          : []),
      }));
    return {
      id,
      name,
      aliases: [...new Set([id, name, ...(oid ? [oid] : [])])],
      abilities: legacy.length > 0
        ? legacy.flatMap((record) => abilities(record["Способности"]))
        : abilities(entry.abilities),
      branches,
    };
  });
}

export function parseConfig(id: string, files: ConfigFiles): LoadedConfig {
  const filenames = CONFIG_FILE_NAMES.filter((filename) => files[filename] !== undefined);
  if (filenames.length === 0) {
    throw new StorageError("Choose one or more configuration data files.");
  }
  if (files.Casts !== undefined && files["casts.json"] !== undefined) {
    throw new StorageError("Choose either casts.json or the legacy Casts file.");
  }
  const casts = files.Casts === undefined ? recordsFromJson(files, "casts.json") : legacyCasts(files.Casts);
  const classRecords = recordsFromJson(files, "Class.json");
  const raceRecords = recordsFromJson(files, "Race.json");
  const classes = identities(classRecords);
  const races = identities(raceRecords);
  const effects = recordsFromJson(files, "Effects.json");
  const damageTypes = recordsFromJson(files, "TypesDamage.json");
  const ruleLinks = recordsFromJson(files, "urls.json");

  return {
    summary: {
      id,
      files: filenames,
      castCount: casts.length,
      classesCount: classes.length,
      racesCount: races.length,
      effectsCount: effects.length,
      damageTypesCount: damageTypes.length,
      ruleLinksCount: ruleLinks.length,
    },
    casts, classes, races, classRecords, raceRecords, effects, damageTypes, ruleLinks,
  };
}
