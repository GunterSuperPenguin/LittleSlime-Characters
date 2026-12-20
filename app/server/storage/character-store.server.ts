import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { avatarMimeType, maxAvatarBytes, readAvatarDataUrl } from "../../features/character/avatar";
import { calculateCharacterRules } from "../../features/character/character-rules";
import { findConfigIdentity, type ConfigIdentity, type ConfigSummary } from "../../config/config";
import {
  canStartWithQuality,
  validateCreation,
  validateCreationDevelopment,
} from "../../features/progression/creation";
import {
  defaultInventoryConfig,
  inventoryCategoryId,
  type InventoryConfig,
} from "../../features/inventory/inventory-config";
import { nextLevelReward, validateLevelUpChoices } from "../../features/progression/level-up";
import { getItemBuffs } from "../../features/inventory/item-buffs";
import { itemBuffMatchesDefinition } from "../../features/inventory/item-buffs.server";
import { isRecord, parseJson, StorageError } from "./storage-json.server";
import { traitBlock } from "../../features/character/traits";
import { defaultRoundingMode } from "../../utils/math";
import { attributeDefinitions, createEmptyWallet, skillMin, type Character } from "../../models/character";
import type { InventoryItem } from "../../models/inventory";
import {
  charactersDirectory,
  withStorageAccess,
  getErrorCode,
  isFolderId,
  findPath,
  findDataFile,
  writeAtomically,
  jsonText,
  listValidRecords,
} from "./files.server";
import { skills, readText, readCharacter } from "./character-input.server";
import { loadConfig, listConfigs, getRoundingMode, getSelectedConfig } from "./config-store.server";

const legacyCombatFields = ["attack", "actions", "counter_actions", "kd", "helmet_kd"] as const;
const avatarExtensions = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/svg+xml": "svg",
  "image/gif": "gif",
  "image/webp": "webp",
} as const;
const storedAvatarName = /^avatar-[a-f0-9]{64}\.(?:png|jpg|svg|gif|webp)$/;
const portableAvatarName = /^avatar\.(?:png|jpg|jpeg|svg|gif|webp)$/;

type CharacterAvatarFile = { name: string; bytes: Buffer };

function decodeCharacterAvatar(avatar: Character["avatar"]): CharacterAvatarFile | undefined {
  if (!avatar) return undefined;
  const separator = avatar.indexOf(",");
  const mime = avatar.slice(5, avatar.indexOf(";")) as keyof typeof avatarExtensions;
  return { name: `avatar.${avatarExtensions[mime]}`, bytes: Buffer.from(avatar.slice(separator + 1), "base64") };
}

function encodeCharacterAvatar({ name, bytes }: CharacterAvatarFile): string {
  const mime = avatarMimeType(name);
  if (!mime || bytes.length > maxAvatarBytes) throw new StorageError("Файл аватара персонажа недопустим.");
  const avatar = readAvatarDataUrl(`data:${mime};base64,${bytes.toString("base64")}`);
  if (!avatar) throw new StorageError("Файл аватара персонажа не является поддерживаемым изображением.");
  return avatar;
}

function legacyCombatData(stored: unknown): Record<string, unknown> {
  return isRecord(stored)
    ? Object.fromEntries(legacyCombatFields.filter((key) => Object.hasOwn(stored, key)).map((key) => [key, stored[key]]))
    : {};
}

async function writeCharacterFile(path: string, character: Character, stored?: unknown) {
  const folder = dirname(path);
  const avatar = decodeCharacterAvatar(character.avatar);
  const previous = isRecord(stored) && typeof stored.avatarFile === "string" && storedAvatarName.test(stored.avatarFile)
    ? stored.avatarFile
    : undefined;
  const next = avatar ? `avatar-${createHash("sha256").update(avatar.bytes).digest("hex")}${extname(avatar.name)}` : undefined;
  const document = { ...characterData(character), ...legacyCombatData(stored), ...(next ? { avatarFile: next } : {}) };
  // Publish the image first so the saved document always points to a complete file.
  if (avatar && next && next !== previous) await writeAtomically(join(folder, next), avatar.bytes);
  try {
    await writeAtomically(path, jsonText(document));
  } catch (error) {
    if (next && next !== previous) await rm(join(folder, next), { force: true }).catch(() => undefined);
    throw error;
  }
  if (previous && previous !== next) {
    await rm(join(folder, previous), { force: true }).catch(() => undefined);
  }
}

async function createCharacterRecord(character: Character, stored?: unknown) {
  await mkdir(charactersDirectory, { recursive: true });
  if (!(await findPath(charactersDirectory))?.isDirectory()) {
    throw new StorageError("Для хранения данных приложения нужны обычные папки.", 409);
  }
  const folder = join(charactersDirectory, character.id);
  try {
    await mkdir(folder);
  } catch (error) {
    if (getErrorCode(error) === "EEXIST") {
      throw new StorageError(`Папка «${character.id}» уже существует.`, 409);
    }
    throw error;
  }
  try {
    await writeCharacterFile(join(folder, "main.json"), character, stored);
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function readCharacterFile(path: string, id: string, includeAvatar = true) {
  const stored = parseJson(await readFile(path, "utf8"), "main.json");
  // Sheets created before the global score cap may contain larger values.
  const character = readCharacter(stored, { clampStoredScores: true });
  if (character.id !== id) {
    throw new StorageError("Идентификатор персонажа должен совпадать с именем его папки.");
  }
  if (includeAvatar && isRecord(stored) && stored.avatarFile !== undefined) {
    const name = stored.avatarFile;
    if (typeof name !== "string" || !storedAvatarName.test(name)) {
      throw new StorageError("Некорректное имя файла аватара персонажа.");
    }
    const avatar = await findDataFile(charactersDirectory, id, name);
    if (avatar.size > maxAvatarBytes) throw new StorageError("Файл аватара персонажа слишком велик.");
    character.avatar = encodeCharacterAvatar({ name, bytes: await readFile(avatar.path) });
  }
  return { character, stored };
}

function hasLegacyClassDevelopment(character: Character, stored: unknown): boolean {
  return !!character.classDevelopment?.length && isRecord(stored) && stored.classDevelopmentRankBase !== 1;
}

function restoreLegacyClassDevelopment(character: Character, classes: readonly ConfigIdentity[]) {
  const branches = findConfigIdentity(classes, character.characterClass)?.branches;
  character.classDevelopment = character.classDevelopment?.map((entry) => ({
    ...entry,
    rank: entry.rank + (branches?.find(({ id }) => id === entry.branchId)?.legacyRankOffset ?? 0),
  }));
}

async function resolveCharacterConfig(character: Character, configs?: readonly ConfigSummary[]) {
  const available = configs ?? await listConfigs();
  const selected = available.find(({ id }) => id === character.configId) ?? await getSelectedConfig(available);
  return selected ? loadConfig(selected.id) : null;
}

function characterData({ avatar: _avatar, ...character }: Character) {
  return { ...character, ...(character.classDevelopment?.length ? { classDevelopmentRankBase: 1 } : {}) };
}

async function loadCharacterRecord(id: string, configs?: readonly ConfigSummary[]) {
  const { path } = await findDataFile(charactersDirectory, id, "main.json");
  const { character, stored } = await readCharacterFile(path, id);
  if (hasLegacyClassDevelopment(character, stored)) {
    const config = await resolveCharacterConfig(character, configs);
    restoreLegacyClassDevelopment(character, config?.classes ?? []);
  }
  return { character, stored };
}

export function loadCharacter(id: string, configs?: readonly ConfigSummary[]): Promise<Character> {
  return withStorageAccess(`character:${id.toLowerCase()}`, async () => (await loadCharacterRecord(id, configs)).character);
}

export function loadCharacterPortable(id: string): Promise<{ document: Record<string, unknown>; avatar?: CharacterAvatarFile }> {
  return withStorageAccess(`character:${id.toLowerCase()}`, async () => {
    const { character, stored } = await loadCharacterRecord(id);
    const avatar = decodeCharacterAvatar(character.avatar);
    const document = { ...characterData(character), ...legacyCombatData(stored), ...(avatar ? { avatarFile: avatar.name } : {}) };
    return { document, avatar };
  });
}

export async function importCharacterPortable(document: unknown, avatar?: CharacterAvatarFile): Promise<Character> {
  if (!isRecord(document)) throw new StorageError("Архив не содержит данных персонажа.");
  if (avatar && (!portableAvatarName.test(avatar.name) || document.avatar != null
    || (document.avatarFile !== undefined && document.avatarFile !== avatar.name))) {
    throw new StorageError("Аватар в архиве не соответствует данным персонажа.");
  }
  if (!avatar && document.avatarFile !== undefined) throw new StorageError("В архиве отсутствует файл аватара персонажа.");

  const character = readCharacter({ ...document, id: randomUUID(), ...(avatar ? { avatar: encodeCharacterAvatar(avatar) } : {}) });
  if (hasLegacyClassDevelopment(character, document)) {
    const config = await resolveCharacterConfig(character);
    restoreLegacyClassDevelopment(character, config?.classes ?? []);
  }
  await createCharacterRecord(character, document);
  return character;
}

export function deleteCharacter(id: string): Promise<void> {
  return withStorageAccess(`character:${id.toLowerCase()}`, async () => {
    const { path } = await findDataFile(charactersDirectory, id, "main.json");
    const retiredFolder = join(charactersDirectory, `.deleted-${randomUUID()}`);
    await rename(dirname(path), retiredFolder);
    await rm(retiredFolder, { recursive: true, force: true });
  });
}

export async function listCharacters(): Promise<Pick<Character, "id" | "name">[]> {
  const characters = await listValidRecords(charactersDirectory, async (id) => {
    const { path } = await findDataFile(charactersDirectory, id, "main.json");
    const { character: { name } } = await readCharacterFile(path, id, false);
    return { id, name };
  });
  return characters.sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
}

export async function createCharacter(name: string): Promise<Character> {
  const attributes = Object.fromEntries(attributeDefinitions.map(({ key }) => [key, 5])) as Character["attributes"];
  const character: Character = {
    id: randomUUID(),
    name: readText(name, "Имя персонажа", 100, true),
    ancestry: "",
    characterClass: "",
    level: 1,
    health: 20,
    attributes,
    skills: Object.fromEntries(skills.map(({ key }) => [key, key === "athletics" ? attributes.strength : skillMin])) as Character["skills"],
    wallet: createEmptyWallet(),
    inventory: [],
    abilities: [],
    backstoryId: null,
    traitIds: [],
    journal: [],
    spells: [],
    activeSpellIds: [],
  };
  await createCharacterRecord(character);
  return character;
}

function inventoryCopyKey({ id: _id, name: _name, equipped: _equipped, ...details }: InventoryItem): string {
  return JSON.stringify(details);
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
    classDevelopment: value.classDevelopment,
    level: value.level,
    health: 0,
    attributes: value.attributes,
    skills: value.skills,
    wallet: value.wallet,
    inventory: value.inventory ?? [],
    backstoryId: value.backstoryId,
    traitIds: value.traitIds,
  });
  const roundingMode = roundingOverride ?? config.roundingMode ?? defaultRoundingMode;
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
  if (!Number.isSafeInteger(character.health)) {
    throw new StorageError("Максимум ХП слишком велик для сохранения. Уменьшите телосложение или бонусы здоровья.");
  }
  await createCharacterRecord(character);
  return character;
}

export function saveCharacter(value: unknown, advancement?: unknown): Promise<Character> {
  const base = readCharacter(value);
  return withStorageAccess(`character:${base.id.toLowerCase()}`, () => saveCharacterDraft(base, value, advancement));
}

async function saveCharacterDraft(base: Character, value: unknown, advancement: unknown): Promise<Character> {
  const { path } = await findDataFile(charactersDirectory, base.id, "main.json");
  const { character: previous, stored } = await readCharacterFile(path, base.id);
  if (base.level !== previous.level) throw new StorageError("Уровень персонажа уже изменился. Обновите лист персонажа.", 409);

  const isLevelUp = advancement !== undefined;
  const legacyDevelopment = hasLegacyClassDevelopment(previous, stored);
  const usesDevelopment = !!base.classDevelopment?.length || !!previous.classDevelopment?.length;
  const changedBackstory = base.backstoryId !== null && base.backstoryId !== previous.backstoryId;
  const previousItems = new Map(previous.inventory.map((item) => [item.id, item]));
  const insertedItems = base.inventory.filter(({ id }) => !previousItems.has(id));
  if (insertedItems.length > 0) {
    // Copies of saved items retain their legacy categories and modifiers.
    const sources = new Map(previous.inventory.map((item) => [inventoryCopyKey(item), item]));
    for (const item of insertedItems) {
      const source = sources.get(inventoryCopyKey(item));
      if (source) previousItems.set(item.id, source);
    }
  }
  const changedCategories = new Set(base.inventory.filter(({ id, category }) => previousItems.get(id)?.category !== category)
    .map(({ category }) => category));
  const changedBuffedItems = base.inventory.filter((item) => item.buffs?.length
    && JSON.stringify(item.buffs) !== JSON.stringify(previousItems.get(item.id)?.buffs));
  const config = isLevelUp || usesDevelopment || base.activeSpellIds.length || changedBackstory
      || changedCategories.size || changedBuffedItems.length || base.traitIds.some((id) => !previous.traitIds.includes(id))
    ? await resolveCharacterConfig(previous)
    : null;
  if (legacyDevelopment) restoreLegacyClassDevelopment(previous, config?.classes ?? []);
  if (isRecord(value) && value.wallet === undefined) base.wallet = previous.wallet;
  if (base.avatar === undefined) base.avatar = previous.avatar;
  base.configId = previous.configId;
  base.maxHealthLoss ??= previous.maxHealthLoss;
  base.statusEffects ??= previous.statusEffects;
  const characterClass = findConfigIdentity(config?.classes ?? [], base.characterClass);
  const previousClass = findConfigIdentity(config?.classes ?? [], previous.characterClass);
  const sameClass = characterClass && previousClass ? characterClass.id === previousClass.id : base.characterClass === previous.characterClass;
  if (isRecord(value) && value.classDevelopment === undefined && sameClass) base.classDevelopment = previous.classDevelopment;

  const levels = config?.levels ?? [];
  const catalog = config?.traits ?? [];
  const roundingOverride = await getRoundingMode();
  const roundingMode = roundingOverride ?? config?.roundingMode ?? defaultRoundingMode;
  let character = base;
  if (isLevelUp) {
    if (!isRecord(advancement)) throw new StorageError("Заполните награды нового уровня.");
    const reward = nextLevelReward(levels, previous.level);
    if (!reward) throw new StorageError("Персонаж уже достиг максимального уровня.");
    character = readCharacter({
      ...base,
      level: advancement.level,
      attributes: advancement.attributes,
      skills: advancement.skills ?? base.skills,
      traitIds: advancement.traitIds,
      classDevelopment: advancement.classDevelopment,
    });
    const error = validateLevelUpChoices(base, character, reward, catalog, roundingMode);
    if (error) throw new StorageError(error);
  }
  const developmentChanged = !sameClass || JSON.stringify(previous.classDevelopment) !== JSON.stringify(character.classDevelopment);
  if (developmentChanged) {
    const error = validateCreationDevelopment(character, characterClass, levels, {
      required: false,
      previous: sameClass ? previous.classDevelopment : undefined,
    });
    if (error) throw new StorageError(error);
  }
  const addedTraits = character.traitIds.filter((id) => !previous.traitIds.includes(id));
  if (character.activeSpellIds.length > 0 || addedTraits.length || changedBackstory || changedCategories.size || changedBuffedItems.length) {
    const inventoryConfig = config?.inventory ?? defaultInventoryConfig;
    if (changedCategories.size) {
      const allowed = inventoryConfig.categories;
      for (const category of changedCategories) {
        if (!allowed.some(({ id }) => id === category)) throw new StorageError("Выберите категорию предмета из активной конфигурации.");
      }
    }
    for (const item of changedBuffedItems) validateInventoryBuffs(item, inventoryConfig, previousItems.get(item.id));
    const rules = calculateCharacterRules(
      character,
      findConfigIdentity(config?.races ?? [], character.ancestry),
      characterClass,
      config?.bonuses ?? [],
      roundingMode,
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
  await writeCharacterFile(path, character, stored);
  return character;
}
