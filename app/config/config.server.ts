import { createHash } from "node:crypto";
import { parseBonusRules, type BonusRule } from "../features/character/bonus-rules";
import type { DamageConfig } from "../features/damage/damage-config";
import { parseDamageConfig } from "../features/damage/damage-config.server";
import type { InventoryConfig } from "../features/inventory/inventory-config";
import { parseInventoryConfig } from "../features/inventory/inventory-config.server";
import {
  configFileNames,
  getConfigFileName,
  normalizeConfigIdentity,
  type ConfigAbility,
  type ConfigBranch,
  type ConfigFileName,
  type ConfigFiles,
  type ConfigIdentity,
  type ConfigLevel,
  type ConfigRaceMovement,
  type ConfigSummary,
  type ReferenceBook,
  type ConfigTrait,
  type ScoreKey,
  type ScoreModifiers,
} from "./config";
import type { RoundingMode } from "../utils/math";
import { attributeDefinitions, skillGroups, type Spell } from "../models/character";
import { isRecord, parseJson, StorageError } from "../server/storage/storage-json.server";

type ConfigRecord = Record<string, unknown>;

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
  damage: DamageConfig;
  ruleLinks: ConfigRecord[];
  referenceBooks: ReferenceBook[];
  traits: ConfigTrait[];
  levels: ConfigLevel[];
  bonuses: BonusRule[];
  inventory: InventoryConfig;
  roundingMode?: RoundingMode;
}

export const maxConfigBytes = 5 * 1024 * 1024;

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
    if (Buffer.byteLength(contents, "utf8") > maxConfigBytes) {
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

function raceField(record: ConfigRecord, legacy: readonly ConfigRecord[], name: string, legacyName = name): unknown {
  const legacyRecord = legacy.find((entry) => entry[name] != null || entry[legacyName] != null);
  return record[name] ?? legacyRecord?.[name] ?? legacyRecord?.[legacyName];
}

function raceMovement(record: ConfigRecord, legacy: readonly ConfigRecord[]): ConfigRaceMovement {
  return {
    baseStickLength: nonnegativeNumber(raceField(record, legacy, "base_stick_length", "основная_длина_палки")),
    stickLengthMultiplier: nonnegativeNumber(raceField(record, legacy, "stick_length_multiplier", "Множитель_палки")) ?? 1,
    actions: nonnegativeCount(raceField(record, legacy, "actions")),
    counteraction: nonnegativeCount(raceField(record, legacy, "counteraction")),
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

attributeDefinitions.forEach(registerModifierKey);
skillGroups.forEach(({ skills }) => skills.forEach(registerModifierKey));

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
        statModifiers: statModifiers(legacyRecords(entries).find((entry) => entry.stat_modifiers != null)?.stat_modifiers),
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
    const description = text(entry.rich_description ?? entry.description
      ?? legacy.find((record) => typeof record["Описание"] === "string")?.["Описание"]);
    const source = text(entry.source_url).trim();
    const legacyHealthMultiplier = legacy.find((record) => record["МножительХП"] !== undefined)?.["МножительХП"];
    const legacyModifiers = legacy.find((record) => record.stat_modifiers !== undefined || record["Статы_Стандарт"] !== undefined);
    const modifiers = entry.stat_modifiers ?? legacyModifiers?.stat_modifiers
      ?? legacyRecords(legacyModifiers?.["Статы_Стандарт"])[0];
    const branches = Array.isArray(entry.branches)
      ? records(entry.branches).map((branch) => ({
        id: text(branch.slug) || text(branch.name),
        name: text(branch.name),
        tiers: records(branch.tiers).flatMap((tier) => {
          const rank = nonnegativeCount(tier.rank);
          return rank === null ? [] : [{
            rank, abilities: abilities(tier.abilities), spellSlots: spellSlots(tier.spell_slots),
            statModifiers: statModifiers(tier.stat_modifiers),
          }];
        }),
      }))
      : legacy.flatMap((record) => legacyBranches(record["Ветви"]));
    return {
      id,
      name,
      ...(description ? { description: description.replaceAll("\\r\\n", "\n") } : {}),
      ...(/^https:\/\//i.test(source) ? { sourceUrl: source } : {}),
      aliases: [...new Set([id, name, ...(oid ? [oid] : [])])],
      abilities: legacy.length > 0
        ? legacy.flatMap((record) => abilities(record["Способности"]))
        : abilities(entry.abilities),
      branches: branches.filter((branch, index) =>
        branch.id && branch.name && branch.tiers.length && branches.findIndex(({ id }) => id === branch.id) === index
      ).map((branch): ConfigBranch => {
        const offset = branch.tiers.some(({ rank }) => rank === 0) ? 1 : 0;
        return {
          ...branch,
          ...(offset ? { legacyRankOffset: 1 } : {}),
          tiers: branch.tiers.filter((tier, index) => branch.tiers.findIndex(({ rank }) => rank === tier.rank) === index)
            .map((tier) => ({ ...tier, rank: tier.rank + offset }))
            .sort((left, right) => left.rank - right.rank),
        };
      }),
      spellSlots: spellSlots(entry.spell_slots ?? legacy.find((record) => record.spell_slots !== undefined)?.spell_slots),
      magicBulletModifier: modifierAmount(entry.magic_bullet_modifier
        ?? legacy.find((record) => record["ДеБаф_к_пулям"] !== undefined)?.["ДеБаф_к_пулям"]),
      healthMultiplier: nonnegativeNumber(entry.health_multiplier ?? legacyHealthMultiplier) ?? 1,
      statModifiers: statModifiers(modifiers),
      ...(kind === "race" ? {
        physicalDamageMultiplier: nonnegativeNumber(raceField(entry, legacy, "physical_damage_multiplier")) ?? 1,
        magicalDamageMultiplier: nonnegativeNumber(raceField(entry, legacy, "magic_damage_multiplier")) ?? 1,
        kdBonus: numeric(entry.kd_bonus ?? legacy.find((record) => record["ДопКД"] != null)?.["ДопКД"]) ?? 0,
        carryWeightBonus: numeric(raceField(entry, legacy, "carry_weight_bonus", "Плюс_веса")) ?? 0,
        carryWeightMultiplier: nonnegativeNumber(raceField(entry, legacy, "carry_weight_multiplier", "Множитель_веса")) ?? 1,
        movement: raceMovement(entry, legacy),
      } : {}),
    };
  });
}

function parseLevels(contents: string | undefined): ConfigLevel[] {
  if (contents === undefined) return [];
  const source = parseJson(contents, "levels.json");
  if (!Array.isArray(source)) throw new StorageError("Файл levels.json должен содержать список уровней.");

  const seen = new Set<number>();
  return source.map((entry): ConfigLevel => {
    if (!isRecord(entry)) throw new StorageError("Уровень в levels.json должен быть объектом.");
    const level = nonnegativeCount(entry.level);
    if (!level || level > 999 || seen.has(level)) {
      throw new StorageError("Номера уровней в levels.json должны быть уникальными целыми числами от 1 до 999.");
    }
    seen.add(level);
    const statPoints = nonnegativeCount(entry.stat_points ?? 0);
    const classPoints = nonnegativeCount(entry.class_points ?? 0);
    const abilityPoints = nonnegativeCount(entry.ability_points ?? 0);
    const unlocked = nonnegativeCount(entry.unlocks_development_level);
    if (statPoints === null || classPoints === null || abilityPoints === null
      || (entry.unlocks_development_level != null && !unlocked)) {
      throw new StorageError(`Некорректные награды уровня ${level} в levels.json.`);
    }
    const choices = entry.trait_choices ?? [];
    if (!Array.isArray(choices)) throw new StorageError(`Некорректные черты уровня ${level} в levels.json.`);
    const traitChoices = choices.map((choice) => {
      const count = isRecord(choice) ? nonnegativeCount(choice.count) : null;
      const categories = isRecord(choice) ? choice.categories : undefined;
      if (!count || !Array.isArray(categories) || categories.length === 0
        || !categories.every((category) => typeof category === "string" && category.trim())) {
        throw new StorageError(`Некорректный выбор черт уровня ${level} в levels.json.`);
      }
      return { count, categories: [...new Set(categories.map((category: string) => category.trim()))] };
    });
    return { level, statPoints, classPoints, abilityPoints, traitChoices, unlocksDevelopmentLevel: unlocked };
  }).sort((a, b) => a.level - b.level);
}

export function parseConfig(id: string, files: ConfigFiles): LoadedConfig {
  const filenames = configFileNames.filter((filename) => files[filename] !== undefined);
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
  const bonuses = files["bonus.json"] === undefined ? [] : parseBonusRules(parseJson(files["bonus.json"], "bonus.json"));
  if (bonuses === null) throw new StorageError("Файл bonus.json содержит некорректные правила бонусов.");
  return {
    damage: parseDamageConfig(damageTypes, effects, recordsFromJson(files, "armor-types.json"),
      files["damage-rules.json"] === undefined ? undefined : parseJson(files["damage-rules.json"], "damage-rules.json")),
    traits, bonuses, roundingMode, levels: parseLevels(files["levels.json"]), inventory: parseInventoryConfig(files, damageTypes),
    summary: {
      id,
      name: text(general.name).trim() || id,
      author: text(general.author).trim(),
      files: filenames,
      castCount: casts.length,
      classesCount: classes.length,
      racesCount: races.length,
      effectsCount: effects.length,
      damageTypesCount: damageTypes.length,
      ruleLinksCount: ruleLinks.length,
      bonusCount: bonuses.length,
    },
    casts, spells, classes, races, classRecords, raceRecords, effects, damageTypes, ruleLinks,
    referenceBooks: referenceBooks(ruleLinks),
  };
}
