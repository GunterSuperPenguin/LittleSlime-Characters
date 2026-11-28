import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { getConfigFileName, getSpellSlots, type ConfigSummary } from "./config";
import { collectConfigFiles, MAX_CONFIG_BYTES, parseConfig, type LoadedConfig } from "./config.server";
import { isRecord, parseJson, StorageError } from "./storage-json.server";
import {
  ATTRIBUTES,
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ITEM_CATEGORIES,
  ITEM_QUALITIES,
  JOURNAL_ALIGNMENTS,
  JOURNAL_FONTS,
  JOURNAL_FONT_MAX,
  JOURNAL_FONT_MIN,
  SKILL_GROUPS,
  SKILL_MAX,
  SKILL_MIN,
  type Character,
  type InventoryItem,
  type Spell,
} from "./model";

export { MAX_CONFIG_BYTES, StorageError };

const appDirectory = process.cwd();
const dataDirectory = resolve(appDirectory, process.env.LITTLESLIME_DATA_DIR || ".");
const charactersDirectory = join(dataDirectory, "characters");
const configsDirectory = join(dataDirectory, "configs");
const settingsFile = join(dataDirectory, "settings.json");
const skillKeys = SKILL_GROUPS.flatMap(({ skills }) => skills.map(({ key }) => key));
const attributeKeys = ATTRIBUTES.map(({ key }) => key);

function getErrorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}

function isFolderId(value: unknown): value is string {
  return typeof value === "string"
    && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)
    && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(value);
}

function readText(value: unknown, label: string, maxLength: number, required = false): string {
  if (typeof value !== "string") {
    throw new StorageError(`${label} must be text.`);
  }
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > maxLength) {
    throw new StorageError(`${label} must contain ${required ? "1" : "0"} to ${maxLength} characters.`);
  }
  return trimmed;
}

function readNumber(value: unknown, label: string, min: number, max: number, integer = true): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new StorageError(`${label} must be ${integer ? "a whole number" : "a number"} between ${min} and ${max}.`);
  }
  return value;
}

function readScores<Key extends string>(value: unknown, keys: readonly Key[], min: number, max: number): Record<Key, number> {
  if (!isRecord(value)) {
    throw new StorageError("Scores must be keyed by their names.");
  }
  return Object.fromEntries(keys.map((key) => [key, readNumber(value[key], key, min, max)])) as Record<Key, number>;
}

function readInventory(value: unknown): InventoryItem[] {
  if (!Array.isArray(value)) {
    throw new StorageError("Inventory must be a list of items.");
  }
  const ids = new Set<string>();
  return value.map((item: unknown) => {
    if (!isRecord(item)) {
      throw new StorageError("Each inventory item must be an object.");
    }
    const id = readText(item.id, "Item ID", 100, true);
    if (ids.has(id)) {
      throw new StorageError("Inventory item IDs must be unique.");
    }
    ids.add(id);
    if (typeof item.category !== "string" || !ITEM_CATEGORIES.includes(item.category)) {
      throw new StorageError("Choose a valid item category.");
    }
    if (typeof item.quality !== "string" || !ITEM_QUALITIES.includes(item.quality)) {
      throw new StorageError("Choose a valid item quality.");
    }
    if (typeof item.equipped !== "boolean") {
      throw new StorageError("Item equipped status must be true or false.");
    }
    return {
      id,
      name: readText(item.name, "Item name", 100, true),
      category: item.category,
      quantity: readNumber(item.quantity, "Item quantity", 1, Number.MAX_SAFE_INTEGER),
      weight: readNumber(item.weight, "Item weight", 0, Number.MAX_SAFE_INTEGER, false),
      equipped: item.equipped,
      description: readText(item.description, "Item description", 4000),
      quality: item.quality,
      armorClass: readNumber(item.armorClass, "Item armor class", 0, Number.MAX_SAFE_INTEGER),
      slashing: readNumber(item.slashing, "Slashing damage", 0, Number.MAX_SAFE_INTEGER),
      piercing: readNumber(item.piercing, "Piercing damage", 0, Number.MAX_SAFE_INTEGER),
      bludgeoning: readNumber(item.bludgeoning, "Bludgeoning damage", 0, Number.MAX_SAFE_INTEGER),
      severity: readNumber(item.severity, "Item severity", 0, Number.MAX_SAFE_INTEGER),
    };
  });
}

function readCharacterEntries<T>(
  value: unknown,
  label: string,
  readEntry: (entry: Record<string, unknown>, id: string) => T,
): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new StorageError(`${label} must be a list.`);

  const ids = new Set<string>();
  return value.map((entry: unknown) => {
    if (!isRecord(entry)) throw new StorageError(`${label} entries must be objects.`);
    const id = readText(entry.id, "Entry ID", 100, true);
    if (ids.has(id)) throw new StorageError(`${label} entry IDs must be unique.`);
    ids.add(id);
    return readEntry(entry, id);
  });
}

function readMarkdown(value: unknown, label: string, limit: number): string {
  if (typeof value !== "string" || value.length > limit) {
    throw new StorageError(`${label} must be text with at most ${limit} characters.`);
  }
  return value;
}

function readChoice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) throw new StorageError(`Choose a valid ${label}.`);
  return choice;
}

function readActiveSpellIds(value: unknown, spells: readonly Spell[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new StorageError("Active spells must be a list.");

  const learned = new Set(spells.map(({ id }) => id));
  const active = new Set<string>();
  for (const id of value) {
    if (typeof id !== "string" || !learned.has(id) || active.has(id)) {
      throw new StorageError("Active spells must refer to distinct learned spells.");
    }
    active.add(id);
  }
  return [...active];
}

function readCharacter(value: unknown): Character {
  if (!isRecord(value) || !isFolderId(value.id)) {
    throw new StorageError("Invalid character ID.");
  }
  const maxHealth = readNumber(value.maxHealth, "Maximum health", 1, Number.MAX_SAFE_INTEGER);
  const spells = readCharacterEntries<Spell>(value.spells, "Learned spells", (entry, id) => ({
    id,
    name: readText(entry.name, "Spell name", MAX_CONFIG_BYTES, true),
    description: readMarkdown(entry.description, "Spell description", MAX_CONFIG_BYTES),
    level: entry.level === null ? null : readNumber(entry.level, "Spell level", 0, Number.MAX_SAFE_INTEGER),
    school: readText(entry.school, "Spell school", MAX_CONFIG_BYTES),
    type: readText(entry.type, "Spell type", MAX_CONFIG_BYTES),
    damage: entry.damage === null ? null : readNumber(entry.damage, "Spell damage", -Number.MAX_VALUE, Number.MAX_VALUE, false),
  }));
  return {
    id: value.id,
    name: readText(value.name, "Character name", 100, true),
    ancestry: readText(value.ancestry, "Ancestry", 100),
    characterClass: readText(value.characterClass, "Class", 100),
    level: readNumber(value.level, "Level", 1, 999),
    health: readNumber(value.health, "Current health", 0, maxHealth),
    maxHealth,
    attributes: readScores(value.attributes, attributeKeys, ATTRIBUTE_MIN, ATTRIBUTE_MAX),
    skills: readScores(value.skills, skillKeys, SKILL_MIN, SKILL_MAX),
    inventory: readInventory(value.inventory),
    abilities: readCharacterEntries(value.abilities, "Abilities", (entry, id) => ({
      id,
      name: readText(entry.name, "Ability name", 100, true),
      description: readMarkdown(entry.description, "Ability description", 20000),
    })),
    journal: readCharacterEntries(value.journal, "Journal notes", (entry, id) => ({
      id,
      title: readText(entry.title, "Note title", 100, true),
      markdown: readMarkdown(entry.markdown, "Note body", 100000),
      alignment: readChoice(entry.alignment, JOURNAL_ALIGNMENTS, "text alignment"),
      fontSize: readNumber(entry.fontSize, "Font size", JOURNAL_FONT_MIN, JOURNAL_FONT_MAX),
      fontFamily: readChoice(entry.fontFamily, JOURNAL_FONTS, "font family"),
    })),
    spells,
    activeSpellIds: readActiveSpellIds(value.activeSpellIds, spells),
  };
}

async function findPath(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (getErrorCode(error) !== "ENOENT") {
      throw error;
    }
    return null;
  }
}

async function listFolders(directory: string): Promise<string[]> {
  const entry = await findPath(directory);
  if (!entry) {
    return [];
  }
  if (!entry.isDirectory()) {
    throw new StorageError("The app data folders must be regular directories.", 409);
  }
  const entries = await readdir(directory, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && isFolderId(entry.name)).map(({ name }) => name);
}

async function findDataFile(directory: string, id: string, name: string) {
  if (!isFolderId(id)) {
    throw new StorageError("Invalid folder ID.");
  }
  const folder = join(directory, id);
  if (!(await findPath(directory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError(`${name} was not found.`, 404);
  }
  const path = join(folder, name);
  const entry = await findPath(path);
  if (!entry?.isFile()) {
    throw new StorageError(`${name} was not found.`, 404);
  }
  return { path, size: entry.size };
}

async function writeAtomically(path: string, content: string): Promise<void> {
  const temporaryPath = join(dirname(path), `.write-${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, content, { encoding: "utf8", flag: "wx" });
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function createDataFile(directory: string, id: string, filename: string, contents: string) {
  await mkdir(directory, { recursive: true });
  if (!(await findPath(directory))?.isDirectory()) {
    throw new StorageError("The app data folders must be regular directories.", 409);
  }
  const folder = join(directory, id);
  try {
    await mkdir(folder);
  } catch (error) {
    if (getErrorCode(error) === "EEXIST") {
      throw new StorageError(`The folder “${id}” already exists.`, 409);
    }
    throw error;
  }
  try {
    await writeAtomically(join(folder, filename), contents);
  } catch (error) {
    await rmdir(folder);
    throw error;
  }
}

async function listValidRecords<T>(directory: string, load: (id: string) => Promise<T>): Promise<T[]> {
  const ids = await listFolders(directory);
  const records: T[] = [];
  for (const id of ids) {
    try {
      records.push(await load(id));
    } catch (error) {
      if (!(error instanceof StorageError) && getErrorCode(error) !== "ENOENT") {
        throw error;
      }
    }
  }
  return records;
}

export async function getVersion(): Promise<string> {
  return (await readFile(join(appDirectory, "version.txt"), "utf8")).trim();
}

export async function loadCharacter(id: string): Promise<Character> {
  const { path } = await findDataFile(charactersDirectory, id, "main.json");
  const character = readCharacter(parseJson(await readFile(path, "utf8"), "main.json"));
  if (character.id !== id) {
    throw new StorageError("The character ID must match its folder name.");
  }
  return character;
}

export async function listCharacters(): Promise<Pick<Character, "id" | "name">[]> {
  const characters = await listValidRecords(charactersDirectory, async (id) => {
    const { name } = await loadCharacter(id);
    return { id, name };
  });
  return characters.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

export async function createCharacter(name: string): Promise<Character> {
  const character: Character = {
    id: randomUUID(),
    name: readText(name, "Character name", 100, true),
    ancestry: "",
    characterClass: "",
    level: 1,
    health: 20,
    maxHealth: 20,
    attributes: Object.fromEntries(attributeKeys.map((key) => [key, ATTRIBUTE_MIN])) as Character["attributes"],
    skills: Object.fromEntries(skillKeys.map((key) => [key, SKILL_MIN])) as Character["skills"],
    inventory: [],
    abilities: [],
    journal: [],
    spells: [],
    activeSpellIds: [],
  };
  await createDataFile(charactersDirectory, character.id, "main.json", jsonText(character));
  return character;
}

export async function saveCharacter(value: unknown): Promise<Character> {
  const character = readCharacter(value);
  const { path } = await findDataFile(charactersDirectory, character.id, "main.json");
  if (character.activeSpellIds.length > 0) {
    const selected = await getSelectedConfig();
    const config = selected ? await loadConfig(selected.id) : null;
    const slots = getSpellSlots(config?.classes ?? [], character.characterClass);
    character.activeSpellIds = character.activeSpellIds.slice(0, slots);
  }
  await writeAtomically(path, jsonText(character));
  return character;
}

export async function loadConfig(id: string): Promise<LoadedConfig> {
  if (!isFolderId(id)) {
    throw new StorageError("Invalid configuration ID.");
  }
  const folder = join(configsDirectory, id);
  if (!(await findPath(configsDirectory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError("The configuration folder was not found.", 404);
  }
  const names = (await readdir(folder)).filter((name) => getConfigFileName(name));
  const files = await Promise.all(names.map(async (name) => {
    const { path, size } = await findDataFile(configsDirectory, id, name);
    if (size > MAX_CONFIG_BYTES) {
      throw new StorageError(`${name} must be 5 MiB or smaller.`, 413);
    }
    return { name, contents: await readFile(path, "utf8") };
  }));
  return parseConfig(id, collectConfigFiles(files));
}

export async function listConfigs(): Promise<ConfigSummary[]> {
  const configs = await listValidRecords(configsDirectory, async (id) => (await loadConfig(id)).summary);
  return configs.sort((left, right) => left.id.localeCompare(right.id));
}

export async function getSelectedConfig(configs?: readonly ConfigSummary[]): Promise<ConfigSummary | null> {
  const available = configs ?? await listConfigs();
  const fallback = available.find(({ id }) => id === "gunter")
    ?? available.find(({ id }) => id === "default") ?? available[0] ?? null;
  if (!(await findPath(settingsFile))?.isFile()) {
    return fallback;
  }
  try {
    const settings = parseJson(await readFile(settingsFile, "utf8"), "settings.json");
    return isRecord(settings)
      ? available.find(({ id }) => id === settings.selectedConfigId) ?? fallback
      : fallback;
  } catch (error) {
    if (!(error instanceof StorageError) && getErrorCode(error) !== "ENOENT") {
      throw error;
    }
    return fallback;
  }
}

export async function selectConfig(id: string): Promise<ConfigSummary> {
  const { summary } = await loadConfig(id);
  await writeAtomically(settingsFile, jsonText({ selectedConfigId: summary.id }));
  return summary;
}

export async function importConfig(id: string, uploads: readonly { name: string; contents: string }[] | string): Promise<ConfigSummary> {
  const folder = id.trim().toLowerCase();
  if (!isFolderId(folder)) {
    throw new StorageError("Use a config name of 1–64 letters, numbers, dashes, or underscores, starting with a letter or number.");
  }
  const files = collectConfigFiles(typeof uploads === "string" ? [{ name: "casts.json", contents: uploads }] : uploads);
  const { summary } = parseConfig(folder, files);
  const existing = await listFolders(configsDirectory);
  if (existing.some((id) => id.toLowerCase() === folder)) {
    throw new StorageError(`The folder “${folder}” already exists.`, 409);
  }
  await mkdir(configsDirectory, { recursive: true });
  const destination = join(configsDirectory, folder);
  const staging = await mkdtemp(join(configsDirectory, ".import-"));
  try {
    for (const [name, contents] of Object.entries(files)) {
      await writeFile(join(staging, name), contents, { encoding: "utf8", flag: "wx" });
    }
    try {
      await rename(staging, destination);
    } catch (error) {
      if (await findPath(destination)) {
        throw new StorageError(`The folder “${folder}” already exists.`, 409);
      }
      throw error;
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  try {
    await writeAtomically(settingsFile, jsonText({ selectedConfigId: folder }));
  } catch (error) {
    for (const name of summary.files) await rm(join(destination, name), { force: true });
    await rmdir(destination);
    throw error;
  }
  return summary;
}
