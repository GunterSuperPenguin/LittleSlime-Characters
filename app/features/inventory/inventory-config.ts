import {
  type InventoryItem,
  type InventoryFieldValue,
  type InventoryField,
  inventoryOptions,
  inventoryFields,
  type InventoryFieldKey,
  type InventoryDetailKey,
} from "../../models/inventory";
import type { ItemArmorBuffs, ItemBuffDefinition } from "../../models/item-buff";

export const inventoryCatalogFiles = [
  "weapons.json", "armor.json", "shields.json", "auxiliary-equipment.json",
  "catalysts.json", "crystals.json", "ointments.json", "potions.json",
] as const;

export interface InventoryCategory {
  id: string;
  label: string;
  fields: InventoryFieldKey[];
}

export interface InventoryTemplate {
  id: string;
  explicitQuality?: boolean;
  layering?: { position: "under" | "over"; compatibleArmorTypeIds?: string[] };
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
  armor: [...qualityFields, "armorClass", "armorType", "armorLayer", "protectionGrade", "coverage"],
  shield: [...qualityFields, "armorClass", "material", "size", "mount", "hands", "handling", "severity", "deployAsCover"],
  helmet: [...qualityFields, "armorClass", "armorLayer", "protectionGrade", "coverage", "raisedVisorCoverage"],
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

export const defaultInventoryConfig: InventoryConfig = {
  fields: inventoryFields,
  categories: inventoryOptions({
    gear: "Снаряжение",
    weapon: "Оружие",
    armor: "Броня",
    shield: "Щит",
    helmet: "Шлем",
    belt: "Пояс",
    backpack: "Рюкзак",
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
    ?? defaultInventoryConfig.categories.find((category) => category.id === id)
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
    name: inventoryFields.name.defaultValue,
    quantity: inventoryFields.quantity.defaultValue,
    weight: inventoryFields.weight.defaultValue,
    equipped: inventoryFields.equipped.defaultValue,
    description: inventoryFields.description.defaultValue,
    quality: config.fields.quality.type === "select" ? config.fields.quality.defaultValue : inventoryFields.quality.defaultValue,
    armorClass: inventoryFields.armorClass.defaultValue,
    slashing: inventoryFields.slashing.defaultValue,
    piercing: inventoryFields.piercing.defaultValue,
    bludgeoning: inventoryFields.bludgeoning.defaultValue,
    severity: inventoryFields.severity.defaultValue,
    cooldown: inventoryFields.cooldown.defaultValue,
    axeBlade: inventoryFields.axeBlade.defaultValue,
  };
}
