import { ITEM_QUALITIES, type InventoryItem } from "./model";
import type { ItemArmorBuffs, ItemBuffDefinition } from "./item-buffs";

export type InventoryFieldValue = string | number | boolean;
export type InventoryFieldOption = { value: string; label: string };
export const INVENTORY_CATALOG_FILES = [
  "weapons.json", "armor.json", "shields.json", "auxiliary-equipment.json",
  "catalysts.json", "crystals.json", "ointments.json", "potions.json",
] as const;
type InventoryFieldBase = { label: string; storage: "item" | "details" };
export type InventoryField = InventoryFieldBase & (
  | { type: "text" | "markdown"; defaultValue: string; maxLength: number; required?: boolean }
  | { type: "select"; defaultValue: string; options: InventoryFieldOption[] }
  | { type: "number"; defaultValue: number; min: number; max: number; allowDecimal: boolean }
  | { type: "checkbox"; defaultValue: boolean }
);

function numberField(label: string, storage: InventoryFieldBase["storage"] = "item", allowDecimal = false) {
  return { type: "number", storage, label, defaultValue: 0, min: 0, max: Number.MAX_SAFE_INTEGER, allowDecimal } as const;
}

function textDetail(label: string) {
  return { type: "text", storage: "details", label, defaultValue: "", maxLength: 100 } as const;
}

function checkField(label: string, storage: InventoryFieldBase["storage"] = "item") {
  return { type: "checkbox", storage, label, defaultValue: false } as const;
}

function options(labels: Record<string, string>): InventoryFieldOption[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

function selectDetail(label: string, choices: InventoryFieldOption[]) {
  return { type: "select" as const, storage: "details" as const, label, defaultValue: "", options: [{ value: "", label: "Не указано" }, ...choices] };
}

const qualityLabels = ["Нет", "Прото", "Плохое", "Стандартное", "Высокое", "Великолепное", "Мастерское", "Мифическое"];

const detailFields = {
  weaponGroup: selectDetail("Группа оружия", options({ blades: "Клинки", axes: "Топоры", piercing: "Колющее", bludgeoning: "Дробящее", ranged: "Дальнобойное", special: "Особое" })),
  hands: numberField("Количество рук", "details"),
  handling: selectDetail("Обращение", options({ light: "Лёгкое", heavy: "Тяжёлое" })),
  reachSticks: numberField("Досягаемость в палках", "details", true),
  rangeSticks: numberField("Дальность без штрафа в палках", "details", true),
  armorType: selectDetail("Тип брони", []),
  protectionGrade: selectDetail("Степень защиты", options({ light: "Лёгкая", medium: "Средняя", heavy: "Тяжёлая" })),
  coverage: textDetail("Покрытие"),
  raisedVisorCoverage: textDetail("Покрытие с поднятым забралом"),
  material: textDetail("Материал"),
  size: textDetail("Размер"),
  mount: textDetail("Крепление"),
  deployAsCover: checkField("Используется как укрытие", "details"),
  volumeLiters: numberField("Объём в литрах", "details", true),
  capacityMagicBullets: numberField("Вместимость магических пуль", "details"),
  unlimitedCapacity: checkField("Неограниченная вместимость", "details"),
  efficiencyMultiplier: { ...numberField("Множитель эффективности", "details", true), defaultValue: 1 },
  maxQuantity: numberField("Предельное количество", "details"),
  beltSlots: numberField("Ячейки пояса", "details"),
  bonusActionUses: numberField("Использований бонусным действием", "details"),
} satisfies Record<string, InventoryField>;

export const INVENTORY_FIELDS = {
  name: { type: "text", storage: "item", label: "Название", defaultValue: "", maxLength: 100, required: true },
  quantity: { ...numberField("Количество"), defaultValue: 1, min: 1 },
  weight: numberField("Вес единицы", "item", true),
  equipped: checkField("Экипировано"),
  description: { type: "markdown", storage: "item", label: "Описание", defaultValue: "", maxLength: 4000 },
  quality: { type: "select", storage: "item", label: "Качество", defaultValue: "Standard", options: ITEM_QUALITIES.map((value, index) => ({ value, label: qualityLabels[index] })) },
  armorClass: numberField("КД"),
  slashing: numberField("Рубящий урон"),
  piercing: numberField("Колющий урон"),
  bludgeoning: numberField("Дробящий урон"),
  severity: numberField("Тяжесть"),
  cooldown: numberField("Базовая перезарядка"),
  axeBlade: checkField("Лезвие топора"),
  ...detailFields,
} satisfies Record<string, InventoryField>;

export type InventoryFieldKey = keyof typeof INVENTORY_FIELDS;
export type InventoryDetailKey = keyof typeof detailFields;

export interface InventoryCategory {
  id: string;
  label: string;
  fields: InventoryFieldKey[];
}

export interface InventoryTemplate {
  id: string;
  explicitQuality?: boolean;
  item: Omit<InventoryItem, "id">;
}

export interface InventoryConfig {
  fields: Record<InventoryFieldKey, InventoryField>;
  categories: InventoryCategory[];
  templates: InventoryTemplate[];
  buffs: ItemBuffDefinition[];
  armorBuffs: ItemArmorBuffs[];
}

const qualityFields: InventoryFieldKey[] = ["quality", "equipped"];
const damageFields: InventoryFieldKey[] = ["slashing", "piercing", "bludgeoning"];
const fieldLayouts: Record<string, InventoryFieldKey[]> = {
  gear: qualityFields,
  weapon: [...qualityFields, "weaponGroup", "hands", "handling", "reachSticks", ...damageFields, "severity", "cooldown", "axeBlade"],
  armor: [...qualityFields, "armorClass", "armorType", "protectionGrade", "coverage"],
  shield: [...qualityFields, "armorClass", "material", "size", "mount", "hands", "handling", "severity", "deployAsCover"],
  helmet: [...qualityFields, "armorClass", "protectionGrade", "coverage", "raisedVisorCoverage"],
  potion: ["quality", "volumeLiters"],
  lubricant: ["quality", "volumeLiters"],
  food: [],
  backpack: [...qualityFields, "maxQuantity"],
  belt: [...qualityFields, "maxQuantity", "beltSlots", "bonusActionUses"],
  catalyst: [...qualityFields, "hands", "handling", "efficiencyMultiplier"],
  crystal: [...qualityFields, "capacityMagicBullets", "unlimitedCapacity"],
  tools: qualityFields,
  magic: qualityFields,
  alchemy: ["quality"],
  consumables: [...damageFields, "rangeSticks"],
};

export function inventoryCategoryId(value: string): string {
  const id = value.trim().toLowerCase();
  if (id === "consumable") return "consumables";
  if (id === "halmet") return "helmet";
  return id || "other";
}

export function defaultInventoryFields(categoryId: string): InventoryFieldKey[] {
  const id = inventoryCategoryId(categoryId);
  const fields = Object.hasOwn(fieldLayouts, id) ? fieldLayouts[id] : [];
  return ["name", "quantity", "weight", ...fields, "description"];
}

export const DEFAULT_INVENTORY_CONFIG: InventoryConfig = {
  fields: INVENTORY_FIELDS,
  categories: options({
    gear: "Снаряжение",
    weapon: "Оружие",
    armor: "Броня",
    shield: "Щит",
    helmet: "Шлем",
    consumables: "Расходный предмет",
    treasure: "Сокровище",
    other: "Прочее",
  }).map(({ value: id, label }) => ({ id, label, fields: defaultInventoryFields(id) })),
  templates: [],
  buffs: [],
  armorBuffs: [],
};

export function getInventoryCategory(config: InventoryConfig, categoryId: string): InventoryCategory {
  const id = inventoryCategoryId(categoryId);
  return config.categories.find((category) => category.id === id)
    ?? DEFAULT_INVENTORY_CONFIG.categories.find((category) => category.id === id)
    ?? { id, label: categoryId, fields: defaultInventoryFields(id) };
}

export function getInventoryFieldValue(item: InventoryItem, config: InventoryConfig, key: InventoryFieldKey): InventoryFieldValue {
  const field = config.fields[key];
  const value = field.storage === "details"
    ? item.details?.[key as InventoryDetailKey]
    : item[key as Exclude<InventoryFieldKey, InventoryDetailKey>];
  return value ?? field.defaultValue;
}

export function setInventoryFieldValue(item: InventoryItem, config: InventoryConfig, key: InventoryFieldKey, value: InventoryFieldValue): InventoryItem {
  if (config.fields[key].storage === "details") {
    return { ...item, details: { ...item.details, [key]: value } };
  }
  return { ...item, [key]: value };
}

export function createInventoryItem(
  id: string,
  config: InventoryConfig,
  categoryId = config.categories[0]?.id ?? "other",
  template?: InventoryTemplate,
): InventoryItem {
  if (template) return { ...template.item, id, templateId: template.id, buffs: [...(template.item.buffs ?? [])] };
  return {
    id,
    category: inventoryCategoryId(categoryId),
    name: INVENTORY_FIELDS.name.defaultValue,
    quantity: INVENTORY_FIELDS.quantity.defaultValue,
    weight: INVENTORY_FIELDS.weight.defaultValue,
    equipped: INVENTORY_FIELDS.equipped.defaultValue,
    description: INVENTORY_FIELDS.description.defaultValue,
    quality: config.fields.quality.type === "select" ? config.fields.quality.defaultValue : INVENTORY_FIELDS.quality.defaultValue,
    armorClass: INVENTORY_FIELDS.armorClass.defaultValue,
    slashing: INVENTORY_FIELDS.slashing.defaultValue,
    piercing: INVENTORY_FIELDS.piercing.defaultValue,
    bludgeoning: INVENTORY_FIELDS.bludgeoning.defaultValue,
    severity: INVENTORY_FIELDS.severity.defaultValue,
    cooldown: INVENTORY_FIELDS.cooldown.defaultValue,
    axeBlade: INVENTORY_FIELDS.axeBlade.defaultValue,
  };
}
