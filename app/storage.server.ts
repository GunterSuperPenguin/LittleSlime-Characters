import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { calculateCharacterScores, findConfigIdentity, getConfigFileName, getSpellSlots, type ConfigSummary } from "./config";
import { collectConfigFiles, MAX_CONFIG_BYTES, parseConfig, type LoadedConfig } from "./config.server";
import { isRecord, parseJson, StorageError } from "./storage-json.server";
import { traitBlock } from "./traits";
import { type RoundingMode } from "./math";
import {
  ATTRIBUTES,
  EDITABLE_COMBAT_FIELDS,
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
const skills = SKILL_GROUPS.flatMap(({ skills }) => [...skills]);
const legacyCombatFields = ["attack", "actions", "counter_actions"] as const;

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
    throw new StorageError(`Поле «${label}» должно содержать текст.`);
  }
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > maxLength) {
    throw new StorageError(`Допустимая длина поля «${label}» — от ${required ? 1 : 0} до ${maxLength} символов.`);
  }
  return trimmed;
}

function readNumber(value: unknown, label: string, min: number, max: number, integer = true): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new StorageError(`В поле «${label}» введите ${integer ? "целое число" : "число"} от ${min} до ${max}.`);
  }
  return value;
}

function readScores<Key extends string>(
  value: unknown,
  fields: readonly { key: Key; label: string }[],
  min: number,
  max: number,
): Record<Key, number> {
  if (!isRecord(value)) {
    throw new StorageError("Значения характеристик и навыков должны быть указаны по именам.");
  }
  return Object.fromEntries(fields.map(({ key, label }) => [key, readNumber(value[key], label, min, max)])) as Record<Key, number>;
}

function readInventory(value: unknown): InventoryItem[] {
  if (!Array.isArray(value)) {
    throw new StorageError("Инвентарь должен содержать список предметов.");
  }
  const ids = new Set<string>();
  return value.map((item: unknown) => {
    if (!isRecord(item)) {
      throw new StorageError("Каждый предмет в инвентаре должен быть записан в виде объекта.");
    }
    const id = readText(item.id, "Идентификатор предмета", 100, true);
    if (ids.has(id)) {
      throw new StorageError("Идентификаторы предметов в инвентаре должны быть уникальными.");
    }
    ids.add(id);
    if (typeof item.category !== "string" || !ITEM_CATEGORIES.includes(item.category)) {
      throw new StorageError("Выберите допустимую категорию предмета.");
    }
    const quality = item.quality === "Excellent" ? "Magnificent" : item.quality === "Masterwork" ? "Masterful" : item.quality;
    if (typeof quality !== "string" || !ITEM_QUALITIES.includes(quality)) {
      throw new StorageError("Выберите допустимое качество предмета.");
    }
    if (typeof item.equipped !== "boolean") {
      throw new StorageError("Для признака «Экипирован» допустимы значения true и false.");
    }
    return {
      id,
      name: readText(item.name, "Название предмета", 100, true),
      category: item.category,
      quantity: readNumber(item.quantity, "Количество предметов", 1, Number.MAX_SAFE_INTEGER),
      weight: readNumber(item.weight, "Вес предмета", 0, Number.MAX_SAFE_INTEGER, false),
      equipped: item.equipped,
      description: readText(item.description, "Описание предмета", 4000),
      quality,
      cooldown: readNumber(item.cooldown ?? 0, "Базовая перезарядка", 0, Number.MAX_SAFE_INTEGER),
      axeBlade: item.axeBlade === true,
      armorClass: readNumber(item.armorClass, "Класс брони", 0, Number.MAX_SAFE_INTEGER),
      slashing: readNumber(item.slashing, "Рубящий урон", 0, Number.MAX_SAFE_INTEGER),
      piercing: readNumber(item.piercing, "Колющий урон", 0, Number.MAX_SAFE_INTEGER),
      bludgeoning: readNumber(item.bludgeoning, "Дробящий урон", 0, Number.MAX_SAFE_INTEGER),
      severity: readNumber(item.severity, "Тяжесть", 0, Number.MAX_SAFE_INTEGER),
    };
  });
}

function readCharacterEntries<T>(
  value: unknown,
  label: string,
  readEntry: (entry: Record<string, unknown>, id: string) => T,
): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new StorageError(`Поле «${label}» должно содержать список.`);

  const ids = new Set<string>();
  return value.map((entry: unknown) => {
    if (!isRecord(entry)) throw new StorageError(`Записи в списке «${label}» должны быть объектами.`);
    const id = readText(entry.id, "Идентификатор записи", 100, true);
    if (ids.has(id)) throw new StorageError(`Идентификаторы записей в списке «${label}» должны быть уникальными.`);
    ids.add(id);
    return readEntry(entry, id);
  });
}

function readMarkdown(value: unknown, label: string, limit: number): string {
  if (typeof value !== "string" || value.length > limit) {
    throw new StorageError(`Поле «${label}» должно содержать текст длиной до ${limit} символов.`);
  }
  return value;
}

function readChoice<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) throw new StorageError(`Выберите допустимое значение для поля «${label}».`);
  return choice;
}

function readActiveSpellIds(value: unknown, spells: readonly Spell[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new StorageError("Поле «Активные заклинания» должно содержать список.");

  const learned = new Set(spells.map(({ id }) => id));
  const active = new Set<string>();
  for (const id of value) {
    if (typeof id !== "string" || !learned.has(id) || active.has(id)) {
      throw new StorageError("В список активных заклинаний можно добавлять только изученные заклинания, по одному разу каждое.");
    }
    active.add(id);
  }
  return [...active];
}

function readCharacter(value: unknown): Character {
  if (!isRecord(value) || !isFolderId(value.id)) {
    throw new StorageError("Некорректный идентификатор персонажа.");
  }
  const spells = readCharacterEntries<Spell>(value.spells, "Изученные заклинания", (entry, id) => ({
    id,
    name: readText(entry.name, "Название заклинания", MAX_CONFIG_BYTES, true),
    description: readMarkdown(entry.description, "Описание заклинания", MAX_CONFIG_BYTES),
    level: entry.level === null ? null : readNumber(entry.level, "Круг заклинания", 0, Number.MAX_SAFE_INTEGER),
    school: readText(entry.school, "Школа заклинания", MAX_CONFIG_BYTES),
    type: readText(entry.type, "Тип заклинания", MAX_CONFIG_BYTES),
    damage: entry.damage === null ? null : readNumber(entry.damage, "Урон заклинания", -Number.MAX_VALUE, Number.MAX_VALUE, false),
  }));
  const traitIds = value.traitIds ?? [];
  if (!Array.isArray(traitIds) || traitIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 100)
    || new Set(traitIds).size !== traitIds.length) throw new StorageError("Идентификаторы черт должны быть допустимыми и уникальными.");
  return {
    backstoryId: value.backstoryId == null ? null : readText(value.backstoryId, "Идентификатор происхождения", 100, true),
    traitIds,
    id: value.id,
    name: readText(value.name, "Имя персонажа", 100, true),
    ancestry: readText(value.ancestry, "Раса", 100),
    characterClass: readText(value.characterClass, "Класс", 100),
    level: readNumber(value.level, "Уровень", 1, 999),
    ...Object.fromEntries(EDITABLE_COMBAT_FIELDS.map(({ key, label }) => [key,
      value[key] == null ? null : readNumber(value[key], label, 0, Number.MAX_SAFE_INTEGER),
    ])),
    health: readNumber(value.health, "Текущие ХП", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    attributes: readScores(value.attributes, ATTRIBUTES, ATTRIBUTE_MIN, ATTRIBUTE_MAX),
    skills: readScores(value.skills, skills, SKILL_MIN, SKILL_MAX),
    inventory: readInventory(value.inventory),
    abilities: readCharacterEntries(value.abilities, "Способности", (entry, id) => ({
      id,
      name: readText(entry.name, "Название способности", 100, true),
      description: readMarkdown(entry.description, "Описание способности", 20000),
    })),
    journal: readCharacterEntries(value.journal, "Записи дневника", (entry, id) => ({
      id,
      title: readText(entry.title, "Заголовок записи", 100, true),
      markdown: readMarkdown(entry.markdown, "Текст записи", 100000),
      alignment: readChoice(entry.alignment, JOURNAL_ALIGNMENTS, "Выравнивание текста"),
      fontSize: readNumber(entry.fontSize, "Размер шрифта", JOURNAL_FONT_MIN, JOURNAL_FONT_MAX),
      fontFamily: readChoice(entry.fontFamily, JOURNAL_FONTS, "Шрифт"),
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
    throw new StorageError("Для хранения данных приложения нужны обычные папки.", 409);
  }
  const entries = await readdir(directory, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && isFolderId(entry.name)).map(({ name }) => name);
}

async function findDataFile(directory: string, id: string, name: string) {
  if (!isFolderId(id)) {
    throw new StorageError("Недопустимое имя папки.");
  }
  const folder = join(directory, id);
  if (!(await findPath(directory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError(`Файл ${name} не найден.`, 404);
  }
  const path = join(folder, name);
  const entry = await findPath(path);
  if (!entry?.isFile()) {
    throw new StorageError(`Файл ${name} не найден.`, 404);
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
    throw new StorageError("Для хранения данных приложения нужны обычные папки.", 409);
  }
  const folder = join(directory, id);
  try {
    await mkdir(folder);
  } catch (error) {
    if (getErrorCode(error) === "EEXIST") {
      throw new StorageError(`Папка «${id}» уже существует.`, 409);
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

async function readCharacterFile(path: string, id: string) {
  const stored = parseJson(await readFile(path, "utf8"), "main.json");
  const character = readCharacter(stored);
  if (character.id !== id) {
    throw new StorageError("Идентификатор персонажа должен совпадать с именем его папки.");
  }
  return { character, stored };
}

export async function loadCharacter(id: string): Promise<Character> {
  const { path } = await findDataFile(charactersDirectory, id, "main.json");
  return (await readCharacterFile(path, id)).character;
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
    name: readText(name, "Имя персонажа", 100, true),
    ancestry: "",
    characterClass: "",
    level: 1,
    health: 20,
    attributes: Object.fromEntries(ATTRIBUTES.map(({ key }) => [key, ATTRIBUTE_MIN])) as Character["attributes"],
    skills: Object.fromEntries(skills.map(({ key }) => [key, SKILL_MIN])) as Character["skills"],
    inventory: [],
    abilities: [],
    backstoryId: null,
    traitIds: [],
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
  const { character: previous, stored } = await readCharacterFile(path, character.id);
  const addedTraits = character.traitIds.filter((id) => !previous.traitIds.includes(id));
  const changedBackstory = character.backstoryId !== null && character.backstoryId !== previous.backstoryId;
  if (character.activeSpellIds.length > 0 || addedTraits.length || changedBackstory) {
    const selected = await getSelectedConfig();
    const config = selected ? await loadConfig(selected.id) : null;
    const catalog = config?.traits ?? [];
    const scores = calculateCharacterScores(
      character,
      findConfigIdentity(config?.races ?? [], character.ancestry),
      findConfigIdentity(config?.classes ?? [], character.characterClass),
    );
    if (changedBackstory && !catalog.some(({ id, category }) => id === character.backstoryId && category === "origin")) {
      throw new StorageError("Выберите происхождение из активной конфигурации.");
    }
    for (const id of [...addedTraits, ...(changedBackstory ? [character.backstoryId] : [])]) {
      const trait = catalog.find((entry) => entry.id === id);
      if (!trait || (addedTraits.includes(trait.id) && trait.category === "origin")) {
        throw new StorageError("Выберите черту из активной конфигурации.");
      }
      const reason = traitBlock(character, trait, catalog, scores);
      if (reason) throw new StorageError(`${trait.name}: ${reason}`);
    }
    const slots = getSpellSlots(config?.classes ?? [], character.characterClass);
    character.activeSpellIds = character.activeSpellIds.slice(0, slots);
  }
  // Preserve old character data without accepting updates to fields now driven by the race.
  const legacyCombat = isRecord(stored)
    ? Object.fromEntries(legacyCombatFields.filter((key) => Object.hasOwn(stored, key)).map((key) => [key, stored[key]]))
    : {};
  await writeAtomically(path, jsonText({ ...character, ...legacyCombat }));
  return character;
}

export async function loadConfig(id: string): Promise<LoadedConfig> {
  if (!isFolderId(id)) {
    throw new StorageError("Некорректный идентификатор конфигурации.");
  }
  const folder = join(configsDirectory, id);
  if (!(await findPath(configsDirectory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError("Папка конфигурации не найдена.", 404);
  }
  const names = (await readdir(folder)).filter((name) => getConfigFileName(name));
  const files = await Promise.all(names.map(async (name) => {
    const { path, size } = await findDataFile(configsDirectory, id, name);
    if (size > MAX_CONFIG_BYTES) {
      throw new StorageError(`Размер файла ${name} не должен превышать 5 МиБ.`, 413);
    }
    return { name, contents: await readFile(path, "utf8") };
  }));
  return parseConfig(id, collectConfigFiles(files));
}

export async function listConfigs(): Promise<ConfigSummary[]> {
  const configs = await listValidRecords(configsDirectory, async (id) => (await loadConfig(id)).summary);
  return configs.sort((left, right) => left.id.localeCompare(right.id));
}

async function readSettings(): Promise<Record<string, unknown>> {
  if (!(await findPath(settingsFile))?.isFile()) {
    return {};
  }
  try {
    const settings = parseJson(await readFile(settingsFile, "utf8"), "settings.json");
    return isRecord(settings) ? settings : {};
  } catch (error) {
    if (!(error instanceof StorageError) && getErrorCode(error) !== "ENOENT") {
      throw error;
    }
    return {};
  }
}

let pendingSettingsWrite = Promise.resolve();

function updateSettings(changes: { selectedConfigId: string } | { roundingMode: RoundingMode | null }): Promise<void> {
  const write = pendingSettingsWrite.then(async () => {
    const settings = await readSettings();
    await mkdir(dataDirectory, { recursive: true });
    await writeAtomically(settingsFile, jsonText({ ...settings, ...changes }));
  });
  pendingSettingsWrite = write.catch(() => {});
  return write;
}

export async function getRoundingMode(): Promise<RoundingMode | null> {
  const { roundingMode } = await readSettings();
  return roundingMode === 0 || roundingMode === 1 || roundingMode === 2 ? roundingMode : null;
}

export function saveRoundingMode(roundingMode: RoundingMode | null): Promise<void> {
  return updateSettings({ roundingMode });
}

export async function getSelectedConfig(configs?: readonly ConfigSummary[]): Promise<ConfigSummary | null> {
  const [available, settings] = await Promise.all([configs ?? listConfigs(), readSettings()]);
  return available.find(({ id }) => id === settings.selectedConfigId)
    ?? available.find(({ id }) => id === "gunter")
    ?? available.find(({ id }) => id === "default") ?? available[0] ?? null;
}

export async function selectConfig(id: string): Promise<ConfigSummary> {
  const { summary } = await loadConfig(id);
  await updateSettings({ selectedConfigId: summary.id });
  return summary;
}

export async function importConfig(id: string, uploads: readonly { name: string; contents: string }[] | string): Promise<ConfigSummary> {
  const folder = id.trim().toLowerCase();
  if (!isFolderId(folder)) {
    throw new StorageError("В имени папки конфигурации должно быть от 1 до 64 символов: латинские буквы, цифры, дефисы или знаки подчёркивания. Начните с буквы или цифры.");
  }
  const files = collectConfigFiles(typeof uploads === "string" ? [{ name: "casts.json", contents: uploads }] : uploads);
  const { summary } = parseConfig(folder, files);
  const existing = await listFolders(configsDirectory);
  if (existing.some((id) => id.toLowerCase() === folder)) {
    throw new StorageError(`Папка «${folder}» уже существует.`, 409);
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
        throw new StorageError(`Папка «${folder}» уже существует.`, 409);
      }
      throw error;
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  try {
    await updateSettings({ selectedConfigId: folder });
  } catch (error) {
    for (const name of summary.files) await rm(join(destination, name), { force: true });
    await rmdir(destination);
    throw error;
  }
  return summary;
}
