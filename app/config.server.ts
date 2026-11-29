import { createHash } from "node:crypto";
import {
  CONFIG_FILE_NAMES, getConfigFileName, normalizeConfigIdentity,
  type ConfigAbility, type ConfigBranch, type ConfigFileName, type ConfigIdentity, type ConfigRaceMovement, type ConfigSummary,
  type ReferenceBook, type ConfigTrait, type ScoreKey, type ScoreModifiers,
} from "./config";
import type { RoundingMode } from "./math";
import { ATTRIBUTES, SKILL_GROUPS, type Spell } from "./model";
import { isRecord, parseJson, StorageError } from "./storage-json.server";

type ConfigRecord = Record<string, unknown>;
export type ConfigFiles = Partial<Record<ConfigFileName, string>>;

export interface LoadedConfig {
  summary: ConfigSummary;
  casts: ConfigRecord[];
  spells: Spell[];
  classes: ConfigIdentity[];
  races: ConfigIdentity[];
  classRecords: ConfigRecord[];
  raceRecords: ConfigRecord[];
  effects: ConfigRecord[];
  damageTypes: ConfigRecord[];
  ruleLinks: ConfigRecord[];
  referenceBooks: ReferenceBook[];
  traits: ConfigTrait[];
  roundingMode?: RoundingMode;
}

export const MAX_CONFIG_BYTES = 5 * 1024 * 1024;

export function collectConfigFiles(uploads: readonly { name: string; contents: string }[]): ConfigFiles {
  const files: ConfigFiles = {};
  for (const { name, contents } of uploads) {
    if (/^(license(?:\.md)?|readme\.md|database-schema\.drawio)$/i.test(name)) continue;
    const filename = getConfigFileName(name);
    if (!filename) {
      throw new StorageError(`Неизвестный файл конфигурации «${name}».`);
    }
    if (files[filename] !== undefined) {
      throw new StorageError(`Добавьте только один файл ${filename}.`);
    }
    if (Buffer.byteLength(contents, "utf8") > MAX_CONFIG_BYTES) {
      throw new StorageError(`Размер файла ${filename} не должен превышать 5 МиБ.`, 413);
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
  if (filename !== "casts.json" && filename !== "traits.json" && isRecord(value)) {
    const entries = Object.entries(value);
    const valid = entries.every(([name, legacy]) => name.trim() && (filename === "urls.json"
      ? typeof legacy === "string" || isRecord(legacy)
      : Array.isArray(legacy) || isRecord(legacy)));
    if (valid) return entries.map(([name, legacy]) => ({ name, legacy }));
  }
  throw new StorageError(`Файл ${filename} должен содержать именованные записи.`);
}

function legacyCast(line: string, isEmbedded = false): ConfigRecord | undefined {
  if (!line.replaceAll("|", "").trim()) return undefined;

  const parts = line.split("|");
  const type = /^[123]$/.test(parts[0]) ? Number(parts.shift()) : 0;
  const [name, school, damage, level, ...description] = parts;
  if (!name?.trim() || description.length === 0) return undefined;

  // Some typed spells embedded in legacy class files have a numeric field before their level.
  const spellLevel = isEmbedded && type > 0 && description.length > 1 && /^\d+$/.test(description[0])
    ? description.shift()
    : level;
  return {
    name, type, school, damage, level: spellLevel,
    rich_description: description.join("|").replaceAll("\\r\\n", "\n"),
  };
}

function legacyCasts(contents: string): ConfigRecord[] {
  return contents.replace(/^\uFEFF/, "").split(/\r?\n/).flatMap((line, index) => {
    const spell = legacyCast(line);
    if (spell) return [spell];
    if (!line.replaceAll("|", "").trim()) return [];
    throw new StorageError(`В файле Casts некорректная запись о заклинании в строке ${index + 1}.`);
  });
}

function records(value: unknown): ConfigRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function referenceBooks(entries: ConfigRecord[]): ReferenceBook[] {
  const seen = new Set<string>();
  return entries.flatMap(({ name, url, legacy }) => {
    const title = text(name).trim();
    const address = text(url ?? (isRecord(legacy) ? legacy.url : legacy)).trim();
    if (!/^https?:\/\//i.test(address)) return [];

    try {
      const { hostname, username, password } = new URL(address);
      if (!hostname || username || password) return [];
      const key = JSON.stringify([title, address]);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ name: title, url: address }];
    } catch {
      return [];
    }
  });
}

function numeric(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : null;
}

function nonnegativeCount(value: unknown): number | null {
  const count = numeric(value);
  return count !== null && count >= 0 && Number.isSafeInteger(count) ? count : null;
}

function spellSlots(value: unknown): number {
  return nonnegativeCount(value) ?? 0;
}

function nonnegativeNumber(value: unknown): number | null {
  const amount = numeric(value);
  return amount !== null && amount >= 0 ? amount : null;
}

function legacyRecords(value: unknown): ConfigRecord[] {
  return isRecord(value) ? [value] : records(value);
}

function raceMovement(record: ConfigRecord, legacy: readonly ConfigRecord[]): ConfigRaceMovement {
  function field(name: string, legacyName = name): unknown {
    const legacyRecord = legacy.find((entry) => entry[name] != null || entry[legacyName] != null);
    return record[name] ?? legacyRecord?.[name] ?? legacyRecord?.[legacyName];
  }

  return {
    baseStickLength: nonnegativeNumber(field("base_stick_length", "основная_длина_палки")),
    stickLengthMultiplier: nonnegativeNumber(field("stick_length_multiplier", "Множитель_палки")) ?? 1,
    actions: nonnegativeCount(field("actions")),
    counteraction: nonnegativeCount(field("counteraction")),
  };
}

const modifierKeys = new Map<string, ScoreKey>([
  ["power", "strength"],
  ["body-type", "constitution"],
  // Legacy dnd-helper files use these labels, including misspellings.
  ["медецина", "medicine"],
  ["расcледование", "investigation"],
  ["обращение-с-животными", "animalHandling"],
  ["интелект", "intelligence"],
  ["запгивание", "intimidation"],
]);

function registerModifierKey({ key, label, englishLabel }: { key: ScoreKey; label: string; englishLabel: string }) {
  for (const name of [key, label, englishLabel]) {
    modifierKeys.set(normalizeConfigIdentity(name), key);
  }
}

ATTRIBUTES.forEach(registerModifierKey);
SKILL_GROUPS.forEach(({ skills }) => skills.forEach(registerModifierKey));

function modifierAmount(value: unknown): number {
  const amount = numeric(value);
  return amount !== null && Number.isSafeInteger(amount) ? amount : 0;
}

function statModifiers(source: unknown): ScoreModifiers {
  const result: ScoreModifiers = {};
  if (!isRecord(source)) return result;

  for (const [name, modifier] of Object.entries(source)) {
    const key = modifierKeys.get(normalizeConfigIdentity(name));
    if (!key) continue;

    // Legacy configurations store the score and roll adjustments as a pair.
    const [scoreValue, rollValue] = Array.isArray(modifier)
      ? modifier
      : isRecord(modifier) ? [modifier.value, modifier.roll] : [];
    const value = modifierAmount(scoreValue);
    const roll = modifierAmount(rollValue);
    if (value !== 0 || roll !== 0) result[key] = { value, roll };
  }
  return result;
}

function legacyBranchTiers(branch: unknown) {
  return legacyRecords(branch).flatMap((tiers) => Object.entries(tiers)).filter(([rank]) => /^\d+$/.test(rank));
}

function embeddedSpells(entry: ConfigRecord): ConfigRecord[] {
  const modern = records(entry.branches).flatMap((branch) => records(branch.tiers).flatMap((tier) => records(tier.spells)));
  const legacy = legacyRecords(entry.legacy).flatMap((record) => [
    record,
    ...legacyRecords(record["Ветви"]).flatMap((group) => Object.values(group).flatMap((branch) => (
      legacyBranchTiers(branch).flatMap(([, entries]) => legacyRecords(entries))
    ))),
  ]).flatMap((record) => {
    const casts = record["Касты"];
    if (!Array.isArray(casts)) return [];
    return casts.flatMap((raw: unknown) => {
      const spell = typeof raw === "string" ? legacyCast(raw, true) : raw;
      return isRecord(spell) ? [spell] : [];
    });
  });
  return [...records(entry.spells), ...modern, ...legacy];
}

const legacySchools = [
  "cantrip", "abjuration", "conjuration", "divination", "enchantment", "evocation",
  "illusion", "necromancy", "transmutation", "none",
];
const legacyTypes = ["standard", "forbidden", "secret", "cursed"];

function spellId(record: ConfigRecord): string {
  const oid = isRecord(record._id) ? text(record._id.$oid) : text(record._id);
  const id = (oid || text(record.id)).trim();
  return id.length <= 100 ? id : "";
}

function normalizeSpells(entries: ConfigRecord[]): Spell[] {
  const reserved = new Set(entries.map(spellId).filter(Boolean));
  const used = new Set<string>();
  const counts = new Map<string, number>();

  return entries.flatMap((record) => {
    const name = text(record.name).trim();
    let id = spellId(record);
    if (!name || (id && used.has(id))) return [];

    const level = text(record.level).trim().toLowerCase() === "заговор" ? 0 : numeric(record.level);
    const school = numeric(record.school ?? record.school_code);
    const type = numeric(record.type);
    const spell: Omit<Spell, "id"> = {
      name,
      description: text(record.rich_description ?? record.description),
      level: level !== null && level >= 0 && Number.isSafeInteger(level) ? level : null,
      school: (school === null ? undefined : legacySchools[school + 1]) ?? text(record.school).trim(),
      type: (type === null ? undefined : legacyTypes[type]) ?? text(record.type).trim(),
      damage: numeric(record.damage),
    };
    if (!id) {
      const key = `spell-${createHash("sha256").update(JSON.stringify(spell)).digest("hex")}`;
      let count = counts.get(key) ?? 0;
      do {
        count++;
        id = `${key}-${count}`;
      } while (reserved.has(id));
      counts.set(key, count);
    }
    used.add(id);
    return [{ id, ...spell }];
  });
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
    tiers: legacyBranchTiers(branch)
      .map(([rank, entries]) => ({
        rank: Number(rank),
        abilities: legacyRecords(entries).flatMap((entry) => abilities(entry["Способности"])),
        spellSlots: spellSlots(legacyRecords(entries).find((entry) => entry.spell_slots !== undefined)?.spell_slots),
      }))
      .sort((left, right) => left.rank - right.rank),
  })));
}

function identities(entries: ConfigRecord[], kind: "race" | "class"): ConfigIdentity[] {
  return entries.map((entry) => {
    const name = text(entry.name);
    const oid = isRecord(entry._id) ? text(entry._id.$oid) : text(entry._id);
    const id = text(entry.slug) || oid || name;
    const legacy = legacyRecords(entry.legacy);
    const legacyHealthMultiplier = legacy.find((record) => record["МножительХП"] !== undefined)?.["МножительХП"];
    const legacyModifiers = legacy.find((record) => record.stat_modifiers !== undefined || record["Статы_Стандарт"] !== undefined);
    const modifiers = entry.stat_modifiers ?? legacyModifiers?.stat_modifiers
      ?? legacyRecords(legacyModifiers?.["Статы_Стандарт"])[0];
    const branches = legacy.length > 0
      ? legacy.flatMap((record) => legacyBranches(record["Ветви"]))
      : records(entry.branches).map((branch) => ({
        id: text(branch.slug) || text(branch.name),
        name: text(branch.name),
        tiers: records(branch.tiers).flatMap((tier) => typeof tier.rank === "number"
          ? [{ rank: tier.rank, abilities: abilities(tier.abilities), spellSlots: spellSlots(tier.spell_slots) }]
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
      spellSlots: spellSlots(entry.spell_slots ?? legacy.find((record) => record.spell_slots !== undefined)?.spell_slots),
      healthMultiplier: nonnegativeNumber(entry.health_multiplier ?? legacyHealthMultiplier) ?? 1,
      statModifiers: statModifiers(modifiers),
      ...(kind === "race" ? { movement: raceMovement(entry, legacy) } : {}),
    };
  });
}

export function parseConfig(id: string, files: ConfigFiles): LoadedConfig {
  const filenames = CONFIG_FILE_NAMES.filter((filename) => files[filename] !== undefined);
  if (filenames.length === 0) {
    throw new StorageError("Выберите хотя бы один файл конфигурации.");
  }
  if (files.Casts !== undefined && files["casts.json"] !== undefined) {
    throw new StorageError("Выберите один из двух файлов: casts.json или Casts старого формата.");
  }
  const casts = files.Casts === undefined ? recordsFromJson(files, "casts.json") : legacyCasts(files.Casts);
  const classRecords = recordsFromJson(files, "Class.json");
  const raceRecords = recordsFromJson(files, "Race.json");
  const spells = normalizeSpells([...casts, ...classRecords.flatMap(embeddedSpells), ...raceRecords.flatMap(embeddedSpells)]);
  const classes = identities(classRecords, "class");
  const races = identities(raceRecords, "race");
  const effects = recordsFromJson(files, "Effects.json");
  const damageTypes = recordsFromJson(files, "TypesDamage.json");
  const ruleLinks = recordsFromJson(files, "urls.json");

  const general = files["main.json"] === undefined ? {} : parseJson(files["main.json"], "main.json");
  if (!isRecord(general)) throw new StorageError("Файл main.json должен содержать объект конфигурации.");
  const rounding = isRecord(general.rounding_rules) ? general.rounding_rules.default_mode : undefined;
  const roundingMode = rounding === 0 || rounding === 1 || rounding === 2 ? rounding : undefined;
  const entries = recordsFromJson(files, "traits.json").sort((a, b) => (numeric(a.sort_order) ?? 0) - (numeric(b.sort_order) ?? 0));
  if (entries.some((entry) => entry.prerequisites_markdown != null && typeof entry.prerequisites_markdown !== "string")) {
    throw new StorageError("Требования к чертам должны быть записаны в формате Markdown.");
  }
  const traits = entries.map((entry): ConfigTrait => ({
    id: spellId(entry) || createHash("sha256").update(JSON.stringify([entry.category, entry.name])).digest("hex"),
    name: text(entry.name).trim(),
    category: text(entry.category).trim(),
    description: text(entry.rich_description),
    prerequisites: text(entry.prerequisites_markdown),
  }));
  if (new Set(traits.map(({ id }) => id)).size !== traits.length) {
    throw new StorageError("Идентификаторы черт должны быть уникальными.");
  }
  return {
    traits, roundingMode,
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
    casts, spells, classes, races, classRecords, raceRecords, effects, damageTypes, ruleLinks,
    referenceBooks: referenceBooks(ruleLinks),
  };
}
