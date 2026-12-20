import { maxAvatarBytes, readAvatarDataUrl } from "../../features/character/avatar";
import { maxConfigBytes } from "../../config/config.server";
import { inventoryFields, type InventoryFieldKey, itemQualities, type InventoryItem } from "../../models/inventory";
import { equipmentSlots, maxLimbCount, requiredLimbs, type Equipment } from "../../features/inventory/equipment";
import { inventoryCategoryId } from "../../features/inventory/inventory-config";
import { readItemBuffs } from "../../features/inventory/item-buffs.server";
import { isRecord, StorageError } from "./storage-json.server";
import {
  attributeDefinitions,
  attributeMax,
  attributeMin,
  coinDenominations,
  countWalletCoins,
  createEmptyWallet,
  journalAlignments,
  journalFonts,
  journalFontMax,
  journalFontMin,
  maxWalletCoins,
  skillGroups,
  skillMax,
  skillMin,
  type Character,
  type Spell,
  type Wallet,
} from "../../models/character";
import { isFolderId } from "./files.server";

export const skills = skillGroups.flatMap(({ skills }) => [...skills]);

export function readText(value: unknown, label: string, maxLength: number, required = false): string {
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
  clampStoredScores: boolean,
): Record<Key, number> {
  if (!isRecord(value)) {
    throw new StorageError("Значения характеристик и навыков должны быть указаны по именам.");
  }
  return Object.fromEntries(fields.map(({ key, label }) => {
    const score = readNumber(value[key], label, min, clampStoredScores ? Number.MAX_SAFE_INTEGER : max);
    return [key, Math.min(score, max)];
  })) as Record<Key, number>;
}

function readInventoryDetails(value: unknown): InventoryItem["details"] {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new StorageError("Параметры предмета должны быть записаны в виде объекта.");
  return Object.fromEntries(Object.entries(value).map(([key, data]) => {
    const field = Object.hasOwn(inventoryFields, key) ? inventoryFields[key as InventoryFieldKey] : undefined;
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

  for (const { key, label } of coinDenominations) {
    wallet[key] = readNumber(value[key], label, 0, maxWalletCoins);
  }
  if (countWalletCoins(wallet) > maxWalletCoins) {
    throw new StorageError(`В кошельке может быть не больше ${maxWalletCoins} монет.`);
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
    if (typeof quality !== "string" || !itemQualities.includes(quality)) {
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
      description: readMarkdown(item.description, inventoryFields.description.label, inventoryFields.description.maxLength),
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

function readEquipment(value: unknown, inventory: InventoryItem[]): Equipment {
  if (!isRecord(value) || !isRecord(value.slots)) throw new StorageError("Некорректная схема экипировки.");
  const limbCount = readNumber(value.limbCount, "Количество конечностей", 1, maxLimbCount);
  const allowed = equipmentSlots(limbCount);
  const items = new Map(inventory.map((item) => [item.id, item]));
  const slots: Equipment["slots"] = {};
  const occupied = new Map<InventoryItem, number>();
  for (const [key, id] of Object.entries(value.slots)) {
    const slot = readChoice(key, allowed, "Ячейка экипировки");
    const item = items.get(readText(id, "Идентификатор предмета", 100, true));
    if (!item?.equipped) throw new StorageError("В ячейке должен быть экипированный предмет из инвентаря.");
    const categories = slot.startsWith("limb") ? ["weapon", "shield", "catalyst"]
      : slot.startsWith("head") ? ["helmet"]
      : slot.startsWith("torso") ? ["armor"] : ["belt"];
    if (!categories.includes(item.category)) throw new StorageError("Предмет не подходит для этой ячейки экипировки.");
    if (slot.startsWith("limb")) {
      occupied.set(item, (occupied.get(item) ?? 0) + 1);
    } else if (Object.values(slots).includes(item.id)) {
      throw new StorageError("Этот предмет уже занимает другую ячейку экипировки.");
    }
    slots[slot] = item.id;
  }
  // Older imports may only carry hand requirements in the active catalog.
  for (const [item, count] of occupied) {
    const hands = item.details?.hands;
    if (typeof hands === "number" && count !== requiredLimbs(item.category, hands)) {
      throw new StorageError("Количество занятых конечностей не соответствует предмету.");
    }
  }
  return { limbCount, slots };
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

export function readCharacter(value: unknown, { clampStoredScores = false } = {}): Character {
  if (!isRecord(value) || !isFolderId(value.id)) {
    throw new StorageError("Некорректный идентификатор персонажа.");
  }
  if (value.configId !== undefined && !isFolderId(value.configId)) {
    throw new StorageError("Некорректный идентификатор конфигурации персонажа.");
  }
  const spells = readCharacterEntries<Spell>(value.spells, "Изученные заклинания", (entry, id) => ({
    id,
    name: readText(entry.name, "Название заклинания", maxConfigBytes, true),
    description: readMarkdown(entry.description, "Описание заклинания", maxConfigBytes),
    level: entry.level === null ? null : readNumber(entry.level, "Круг заклинания", 0, Number.MAX_SAFE_INTEGER),
    school: readText(entry.school, "Школа заклинания", maxConfigBytes),
    type: readText(entry.type, "Тип заклинания", maxConfigBytes),
    damage: entry.damage === null ? null : readNumber(entry.damage, "Урон заклинания", -Number.MAX_VALUE, Number.MAX_VALUE, false),
  }));
  const traitIds = value.traitIds ?? [];
  if (!Array.isArray(traitIds) || traitIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 100)
    || new Set(traitIds).size !== traitIds.length) throw new StorageError("Идентификаторы черт должны быть допустимыми и уникальными.");
  const development = value.classDevelopment;
  if (development !== undefined && !Array.isArray(development)) {
    throw new StorageError("Некорректный путь развития класса.");
  }
  const classDevelopment = development?.map((entry: unknown) => {
    if (!isRecord(entry)) throw new StorageError("Некорректный ранг развития класса.");
    return {
      branchId: readText(entry.branchId, "Ветвь развития", 200, true),
      rank: readNumber(entry.rank, "Ранг развития", 0, Number.MAX_SAFE_INTEGER),
    };
  });
  const statuses = value.statusEffects;
  if (statuses !== undefined && !Array.isArray(statuses)) {
    throw new StorageError("Эффекты состояния должны быть списком.");
  }
  const statusEffects = statuses?.map((entry: unknown) => {
    if (!isRecord(entry)) throw new StorageError("Некорректный эффект состояния.");
    const level = readNumber(entry.level, "Уровень эффекта", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    if (level === 0) throw new StorageError("Нулевой уровень не является действующим эффектом.");
    return { id: readText(entry.id, "Идентификатор эффекта", 100, true), level };
  });
  if (statusEffects && new Set(statusEffects.map(({ id }) => id)).size !== statusEffects.length) {
    throw new StorageError("Эффект состояния можно добавить только один раз.");
  }
  const avatar = readAvatarDataUrl(value.avatar);
  if (value.avatar != null && !avatar) {
    throw new StorageError(`Аватар должен быть изображением PNG, JPEG, SVG, GIF или WebP размером до ${maxAvatarBytes / 1024 / 1024} МиБ.`);
  }
  const level = readNumber(value.level, "Уровень", 1, 999);
  const attributes = readScores(value.attributes, attributeDefinitions, attributeMin, attributeMax, clampStoredScores);
  const skillValues = isRecord(value.skills) ? { ...value.skills, athletics: attributes.strength } : value.skills;
  const inventory = readInventory(value.inventory);
  return {
    backstoryId: value.backstoryId == null ? null : readText(value.backstoryId, "Идентификатор происхождения", 100, true),
    traitIds,
    ...(classDevelopment?.length ? { classDevelopment } : {}),
    id: value.id,
    ...(value.configId === undefined ? {} : { configId: value.configId }),
    name: readText(value.name, "Имя персонажа", 100, true),
    ...(value.avatar === undefined ? {} : { avatar }),
    ancestry: readText(value.ancestry, "Раса", 100),
    characterClass: readText(value.characterClass, "Класс", 100),
    level,
    health: readNumber(value.health, "Текущие ХП", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    ...(value.maxHealthLoss === undefined ? {} : {
      maxHealthLoss: readNumber(value.maxHealthLoss, "Потеря максимальных ХП", 0, Number.MAX_SAFE_INTEGER),
    }),
    ...(statusEffects === undefined ? {} : { statusEffects }),
    attributes,
    skills: readScores(skillValues, skills, skillMin, skillMax, clampStoredScores),
    wallet: readWallet(value.wallet),
    inventory,
    ...(value.equipment === undefined ? {} : { equipment: readEquipment(value.equipment, inventory) }),
    abilities: readCharacterEntries(value.abilities, "Способности", (entry, id) => ({
      id,
      name: readText(entry.name, "Название способности", 100, true),
      description: readMarkdown(entry.description, "Описание способности", 20000),
    })),
    journal: readCharacterEntries(value.journal, "Записи дневника", (entry, id) => ({
      id,
      title: readText(entry.title, "Заголовок записи", 100, true),
      markdown: readMarkdown(entry.markdown, "Текст записи", 100000),
      alignment: readChoice(entry.alignment, journalAlignments, "Выравнивание текста"),
      fontSize: readNumber(entry.fontSize, "Размер шрифта", journalFontMin, journalFontMax),
      fontFamily: readChoice(entry.fontFamily, journalFonts, "Шрифт"),
    })),
    spells,
    activeSpellIds: readActiveSpellIds(value.activeSpellIds, spells),
  };
}
