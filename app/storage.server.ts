import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { MAX_AVATAR_BYTES, readAvatarDataUrl } from "./avatar";
import { calculateCharacterRules } from "./character-rules";
import { findConfigIdentity, getConfigFileName, type ConfigSummary } from "./config";
import { collectConfigFiles, MAX_CONFIG_BYTES, parseConfig, type ConfigFiles, type LoadedConfig } from "./config.server";
import { canStartWithQuality, validateCreation } from "./creation";
import { fetchGitHubConfig } from "./github-config.server";
import {
  DEFAULT_INVENTORY_CONFIG, INVENTORY_FIELDS, inventoryCategoryId, type InventoryConfig, type InventoryFieldKey,
} from "./inventory-config";
import { getItemBuffs } from "./item-buffs";
import { itemBuffMatchesDefinition, readItemBuffs } from "./item-buffs.server";
import { isRecord, parseJson, StorageError } from "./storage-json.server";
import { traitBlock } from "./traits";
import { DEFAULT_ROUNDING_MODE, type RoundingMode } from "./math";
import {
  ATTRIBUTES,
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  COIN_DENOMINATIONS,
  countWalletCoins,
  createEmptyWallet,
  ITEM_QUALITIES,
  JOURNAL_ALIGNMENTS,
  JOURNAL_FONTS,
  JOURNAL_FONT_MAX,
  JOURNAL_FONT_MIN,
  MAX_WALLET_COINS,
  SKILL_GROUPS,
  SKILL_MAX,
  SKILL_MIN,
  type Character,
  type InventoryItem,
  type Spell,
  type Wallet,
} from "./model";

export { MAX_CONFIG_BYTES, StorageError };

const appDirectory = process.cwd();
const dataDirectory = resolve(appDirectory, process.env.LITTLESLIME_DATA_DIR || ".");
const charactersDirectory = join(dataDirectory, "characters");
const configsDirectory = join(dataDirectory, "configs");
const settingsFile = join(dataDirectory, "settings.json");
const skills = SKILL_GROUPS.flatMap(({ skills }) => [...skills]);
const legacyCombatFields = ["attack", "actions", "counter_actions", "kd", "helmet_kd"] as const;
const githubSourceFilename = ".github-source.json";
const configOperations = new Map<string, Promise<void>>();

type StoredGitHubSource = { url: string; snapshot: string };

function withConfigAccess<T>(id: string, operation: () => Promise<T>): Promise<T> {
  const result = (configOperations.get(id) ?? Promise.resolve()).then(operation);
  const finished = result.then(() => {}, () => {});
  configOperations.set(id, finished);
  return result.finally(() => {
    if (configOperations.get(id) === finished) configOperations.delete(id);
  });
}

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

function readInventoryDetails(value: unknown): InventoryItem["details"] {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new StorageError("Параметры предмета должны быть записаны в виде объекта.");
  return Object.fromEntries(Object.entries(value).map(([key, data]) => {
    const field = Object.hasOwn(INVENTORY_FIELDS, key) ? INVENTORY_FIELDS[key as InventoryFieldKey] : undefined;
    if (!field || field.storage !== "details") throw new StorageError("Неизвестный параметр предмета.");
    if (field.type === "number") return [key, readNumber(data, field.label, field.min, field.max, !field.allowDecimal)];
    if (field.type === "checkbox") {
      if (typeof data !== "boolean") throw new StorageError(`Для признака «${field.label}» допустимы значения true и false.`);
      return [key, data];
    }
    return [key, readText(data, field.label, field.type === "text" ? field.maxLength : 100)];
  }));
}

function readWallet(value: unknown): Wallet {
  const wallet = createEmptyWallet();
  if (value === undefined) return wallet;
  if (!isRecord(value)) throw new StorageError("Кошелёк должен содержать количество монет каждого номинала.");

  for (const { key, label } of COIN_DENOMINATIONS) {
    wallet[key] = readNumber(value[key], label, 0, MAX_WALLET_COINS);
  }
  if (countWalletCoins(wallet) > MAX_WALLET_COINS) {
    throw new StorageError(`В кошельке может быть не больше ${MAX_WALLET_COINS} монет.`);
  }
  return wallet;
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
    const category = typeof item.category === "string" ? inventoryCategoryId(item.category) : "";
    if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(category)) {
      throw new StorageError("Выберите допустимую категорию предмета.");
    }
    const quality = item.quality === "Excellent" ? "Magnificent" : item.quality === "Masterwork" ? "Masterful" : item.quality;
    if (typeof quality !== "string" || !ITEM_QUALITIES.includes(quality)) {
      throw new StorageError("Выберите допустимое качество предмета.");
    }
    if (typeof item.equipped !== "boolean") {
      throw new StorageError("Для признака «Экипирован» допустимы значения true и false.");
    }
    if (item.ignoresArmorTypePenalties !== undefined && typeof item.ignoresArmorTypePenalties !== "boolean") {
      throw new StorageError("Некорректное исключение из штрафов типа брони.");
    }
    return {
      id,
      name: readText(item.name, "Название предмета", 100, true),
      category,
      quantity: readNumber(item.quantity, "Количество предметов", 1, Number.MAX_SAFE_INTEGER),
      weight: readNumber(item.weight, "Вес предмета", 0, Number.MAX_SAFE_INTEGER, false),
      equipped: item.equipped,
      description: readMarkdown(item.description, INVENTORY_FIELDS.description.label, INVENTORY_FIELDS.description.maxLength),
      quality,
      cooldown: readNumber(item.cooldown ?? 0, "Базовая перезарядка", 0, Number.MAX_SAFE_INTEGER),
      axeBlade: item.axeBlade === true,
      armorClass: readNumber(item.armorClass, "Класс брони", 0, Number.MAX_SAFE_INTEGER),
      slashing: readNumber(item.slashing, "Рубящий урон", 0, Number.MAX_SAFE_INTEGER),
      piercing: readNumber(item.piercing, "Колющий урон", 0, Number.MAX_SAFE_INTEGER),
      bludgeoning: readNumber(item.bludgeoning, "Дробящий урон", 0, Number.MAX_SAFE_INTEGER),
      severity: readNumber(item.severity, "Тяжесть", 0, Number.MAX_SAFE_INTEGER),
      ...(item.templateId === undefined ? {} : { templateId: readText(item.templateId, "Идентификатор шаблона предмета", 100, true) }),
      ...(item.buffs === undefined ? {} : { buffs: readItemBuffs(item.buffs, String(item.name)) }),
      ...(item.ignoresArmorTypePenalties === undefined ? {} : { ignoresArmorTypePenalties: item.ignoresArmorTypePenalties }),
      details: readInventoryDetails(item.details),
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
  if (value.configId !== undefined && !isFolderId(value.configId)) {
    throw new StorageError("Некорректный идентификатор конфигурации персонажа.");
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
  const avatar = readAvatarDataUrl(value.avatar);
  if (value.avatar != null && !avatar) {
    throw new StorageError(`Аватар должен быть изображением PNG, JPEG, SVG, GIF или WebP размером до ${MAX_AVATAR_BYTES / 1024 / 1024} МиБ.`);
  }
  return {
    backstoryId: value.backstoryId == null ? null : readText(value.backstoryId, "Идентификатор происхождения", 100, true),
    traitIds,
    id: value.id,
    ...(value.configId === undefined ? {} : { configId: value.configId }),
    name: readText(value.name, "Имя персонажа", 100, true),
    ...(value.avatar === undefined ? {} : { avatar }),
    ancestry: readText(value.ancestry, "Раса", 100),
    characterClass: readText(value.characterClass, "Класс", 100),
    level: readNumber(value.level, "Уровень", 1, 999),
    health: readNumber(value.health, "Текущие ХП", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    attributes: readScores(value.attributes, ATTRIBUTES, ATTRIBUTE_MIN, ATTRIBUTE_MAX),
    skills: readScores(value.skills, skills, SKILL_MIN, SKILL_MAX),
    wallet: readWallet(value.wallet),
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
    attributes: Object.fromEntries(ATTRIBUTES.map(({ key }) => [key, 5])) as Character["attributes"],
    skills: Object.fromEntries(skills.map(({ key }) => [key, SKILL_MIN])) as Character["skills"],
    wallet: createEmptyWallet(),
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

function validateInventoryBuffs(item: InventoryItem, config: InventoryConfig, previous?: InventoryItem) {
  const inherited = getItemBuffs({ ...item, buffs: undefined }, config);
  const existing = new Set([...(previous ? getItemBuffs(previous, config) : []), ...inherited]
    .map((buff) => JSON.stringify(buff)));
  for (const buff of item.buffs ?? []) {
    if (existing.has(JSON.stringify(buff))) continue;
    const definition = config.buffs.find(({ slug }) => slug === buff.tag);
    if (!definition || !itemBuffMatchesDefinition(buff, definition)) {
      throw new StorageError(`Выберите допустимый бонус для «${item.name}» из активной конфигурации.`);
    }
  }
}

export async function createCharacterFromDraft(configId: string, value: unknown): Promise<Character> {
  if (!isRecord(value) || !isFolderId(configId)) {
    throw new StorageError("Выберите систему и заполните данные персонажа.");
  }
  const [config, roundingOverride] = await Promise.all([loadConfig(configId), getRoundingMode()]);
  const character = readCharacter({
    id: randomUUID(),
    configId: config.summary.id,
    name: value.name,
    avatar: value.avatar,
    ancestry: value.ancestry ?? "",
    characterClass: value.characterClass ?? "",
    level: value.level,
    health: 0,
    attributes: value.attributes,
    skills: value.skills,
    wallet: value.wallet,
    inventory: value.inventory ?? [],
    backstoryId: value.backstoryId,
    traitIds: value.traitIds,
  });
  const roundingMode = roundingOverride ?? config.roundingMode ?? DEFAULT_ROUNDING_MODE;
  const error = validateCreation(character, config, roundingMode);
  if (error) throw new StorageError(error);

  for (const item of character.inventory) {
    if (!config.inventory.categories.some(({ id }) => id === item.category)) {
      throw new StorageError(`Выберите категорию для «${item.name}» из выбранной конфигурации.`);
    }
    if (item.templateId) {
      const template = config.inventory.templates.find(({ id }) => id === item.templateId);
      if (!template || inventoryCategoryId(template.item.category) !== item.category) {
        throw new StorageError(`Шаблон «${item.name}» отсутствует в выбранной категории.`);
      }
      if (template.explicitQuality && !canStartWithQuality(template.item.quality)) {
        throw new StorageError(`Фиксированное качество шаблона «${template.item.name}» выше допустимого для стартового предмета.`);
      }
    }
    validateInventoryBuffs(item, config.inventory);
  }

  const race = findConfigIdentity(config.races, character.ancestry);
  const characterClass = findConfigIdentity(config.classes, character.characterClass);
  character.ancestry = race?.name ?? character.ancestry;
  character.characterClass = characterClass?.name ?? character.characterClass;
  character.health = calculateCharacterRules(character, race, characterClass, config.bonuses, roundingMode, config.inventory).maxHealth;
  await createDataFile(charactersDirectory, character.id, "main.json", jsonText(character));
  return character;
}

export async function saveCharacter(value: unknown): Promise<Character> {
  const character = readCharacter(value);
  const { path } = await findDataFile(charactersDirectory, character.id, "main.json");
  const { character: previous, stored } = await readCharacterFile(path, character.id);
  if (isRecord(value) && value.wallet === undefined) character.wallet = previous.wallet;
  if (character.avatar === undefined) character.avatar = previous.avatar;
  character.configId = previous.configId;
  const addedTraits = character.traitIds.filter((id) => !previous.traitIds.includes(id));
  const changedBackstory = character.backstoryId !== null && character.backstoryId !== previous.backstoryId;
  const previousItems = new Map(previous.inventory.map((item) => [item.id, item]));
  const changedCategories = new Set(character.inventory.filter(({ id, category }) => previousItems.get(id)?.category !== category)
    .map(({ category }) => category));
  const changedBuffedItems = character.inventory.filter((item) => item.buffs?.length
    && JSON.stringify(item.buffs) !== JSON.stringify(previousItems.get(item.id)?.buffs));
  if (character.activeSpellIds.length > 0 || addedTraits.length || changedBackstory || changedCategories.size || changedBuffedItems.length) {
    const [available, roundingOverride] = await Promise.all([listConfigs(), getRoundingMode()]);
    const selected = available.find(({ id }) => id === character.configId) ?? await getSelectedConfig(available);
    const config = selected ? await loadConfig(selected.id) : null;
    const inventoryConfig = config?.inventory ?? DEFAULT_INVENTORY_CONFIG;
    if (changedCategories.size) {
      const allowed = inventoryConfig.categories;
      for (const category of changedCategories) {
        if (!allowed.some(({ id }) => id === category)) throw new StorageError("Выберите категорию предмета из активной конфигурации.");
      }
    }
    for (const item of changedBuffedItems) validateInventoryBuffs(item, inventoryConfig, previousItems.get(item.id));
    const catalog = config?.traits ?? [];
    const rules = calculateCharacterRules(
      character,
      findConfigIdentity(config?.races ?? [], character.ancestry),
      findConfigIdentity(config?.classes ?? [], character.characterClass),
      config?.bonuses ?? [],
      roundingOverride ?? config?.roundingMode ?? DEFAULT_ROUNDING_MODE,
      inventoryConfig,
    );
    if (changedBackstory && !catalog.some(({ id, category }) => id === character.backstoryId && category === "origin")) {
      throw new StorageError("Выберите происхождение из активной конфигурации.");
    }
    for (const id of [...addedTraits, ...(changedBackstory ? [character.backstoryId] : [])]) {
      const trait = catalog.find((entry) => entry.id === id);
      if (!trait || (addedTraits.includes(trait.id) && trait.category === "origin")) {
        throw new StorageError("Выберите черту из активной конфигурации.");
      }
      const reason = traitBlock(character, trait, catalog, rules.scores);
      if (reason) throw new StorageError(`${trait.name}: ${reason}`);
    }
    character.activeSpellIds = character.activeSpellIds.slice(0, rules.spellSlots);
  }
  // Preserve previously saved values for combat fields that are now derived.
  const legacyCombat = isRecord(stored)
    ? Object.fromEntries(legacyCombatFields.filter((key) => Object.hasOwn(stored, key)).map((key) => [key, stored[key]]))
    : {};
  await writeAtomically(path, jsonText({ ...character, ...legacyCombat }));
  return character;
}

async function findConfigFolder(id: string): Promise<string> {
  if (!isFolderId(id)) {
    throw new StorageError("Некорректный идентификатор конфигурации.");
  }
  const folder = join(configsDirectory, id);
  if (!(await findPath(configsDirectory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError("Папка конфигурации не найдена.", 404);
  }
  return folder;
}

async function readGitHubSource(folder: string): Promise<StoredGitHubSource | null> {
  const path = join(folder, githubSourceFilename);
  const info = await findPath(path);
  if (!info) return null;
  if (!info.isFile() || info.size > 16 * 1024) {
    throw new StorageError("Не удалось прочитать источник конфигурации GitHub.");
  }
  const stored = parseJson(await readFile(path, "utf8"), githubSourceFilename);
  if (!isRecord(stored) || typeof stored.url !== "string" || !stored.url.startsWith("https://github.com/")
    || typeof stored.snapshot !== "string" || !/^\.github-[a-f0-9-]{36}$/.test(stored.snapshot)) {
    throw new StorageError("Некорректный источник конфигурации GitHub.");
  }
  return { url: stored.url, snapshot: stored.snapshot };
}

async function readConfigFiles(folder: string): Promise<ConfigFiles> {
  if (!(await findPath(folder))?.isDirectory()) {
    throw new StorageError("Папка конфигурации не найдена.", 404);
  }
  const names = (await readdir(folder)).filter((name) => getConfigFileName(name));
  const files = await Promise.all(names.map(async (name) => {
    const path = join(folder, name);
    const info = await findPath(path);
    if (!info?.isFile()) throw new StorageError(`Файл ${name} не найден.`, 404);
    if (info.size > MAX_CONFIG_BYTES) {
      throw new StorageError(`Размер файла ${name} не должен превышать 5 МиБ.`, 413);
    }
    return { name, contents: await readFile(path, "utf8") };
  }));
  return collectConfigFiles(files);
}

export function loadConfig(id: string): Promise<LoadedConfig> {
  return withConfigAccess(id.toLowerCase(), async () => {
    const folder = await findConfigFolder(id);
    const source = await readGitHubSource(folder);
    const files = await readConfigFiles(source ? join(folder, source.snapshot) : folder);
    const config = parseConfig(id, files);
    if (source) config.summary.githubUrl = source.url;
    return config;
  });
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

async function writeGitHubSnapshot(folder: string, url: string, files: ConfigFiles): Promise<void> {
  const snapshot = `.github-${randomUUID()}`;
  const path = join(folder, snapshot);
  await mkdir(path);
  try {
    for (const [name, contents] of Object.entries(files)) {
      await writeFile(join(path, name), contents, { encoding: "utf8", flag: "wx" });
    }
    // Publish only complete snapshots. A failed download or write leaves the old source active.
    await writeAtomically(join(folder, githubSourceFilename), jsonText({ url, snapshot }));
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
}

export async function downloadGitHubConfig(url: string): Promise<ConfigSummary> {
  const { sourceUrl, suggestedId, uploads } = await fetchGitHubConfig(url);
  const suffix = createHash("sha256").update(sourceUrl).digest("hex").slice(0, 12);
  const prefix = isFolderId(suggestedId) ? suggestedId.slice(0, 51) : "github-config";
  const id = `${prefix}-${suffix}`;
  const files = collectConfigFiles(uploads);
  const { summary } = parseConfig(id, files);
  return withConfigAccess(id, async () => {
    await mkdir(configsDirectory, { recursive: true });
    if (!(await findPath(configsDirectory))?.isDirectory()) {
      throw new StorageError("Для хранения данных приложения нужны обычные папки.", 409);
    }
    const destination = join(configsDirectory, id);
    if (await findPath(destination)) {
      throw new StorageError("Эта конфигурация уже скачана. Воспользуйтесь кнопкой обновления.", 409);
    }
    const staging = await mkdtemp(join(configsDirectory, ".import-"));
    try {
      await writeGitHubSnapshot(staging, sourceUrl, files);
      await rename(staging, destination);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    try {
      await updateSettings({ selectedConfigId: id });
    } catch (error) {
      await rm(destination, { recursive: true, force: true });
      throw error;
    }
    return { ...summary, githubUrl: sourceUrl };
  });
}

export function updateGitHubConfig(id: string): Promise<ConfigSummary> {
  return withConfigAccess(id.toLowerCase(), async () => {
    const folder = await findConfigFolder(id);
    const source = await readGitHubSource(folder);
    if (!source) throw new StorageError("У этой конфигурации нет источника на GitHub.");

    const { uploads } = await fetchGitHubConfig(source.url);
    const files = collectConfigFiles(uploads);
    const { summary } = parseConfig(id, files);
    await writeGitHubSnapshot(folder, source.url, files);
    await rm(join(folder, source.snapshot), { recursive: true, force: true }).catch((error: unknown) => console.error(error));
    return { ...summary, githubUrl: source.url };
  });
}
