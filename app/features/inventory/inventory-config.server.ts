import { createHash } from "node:crypto";
import type { ConfigFiles } from "../../config/config";
import {
  createInventoryItem,
  defaultInventoryFields,
  defaultInventoryConfig,
  inventoryCatalogFiles,
  inventoryCategoryId,
  type InventoryCategory,
  type InventoryConfig,
  type InventoryTemplate,
} from "./inventory-config";
import {
  inventoryFields,
  type InventoryDetailKey,
  type InventoryFieldKey,
  itemQualities,
  type InventoryItem,
} from "../../models/inventory";
import { parseItemBuffDefinitions, readItemBuffs } from "./item-buffs.server";
import { isRecord, parseJson, StorageError } from "../../server/storage/storage-json.server";

type RecordData = Record<string, unknown>;

function namedRecords(files: ConfigFiles, filename: keyof ConfigFiles): RecordData[] {
  const contents = files[filename];
  if (contents === undefined) return [];
  const entries = parseJson(contents, filename);
  if (!Array.isArray(entries) || !entries.every((entry): entry is RecordData => isRecord(entry) && text(entry.name) !== "")) {
    throw new StorageError(`Файл ${filename} должен содержать именованные записи.`);
  }
  return entries;
}

function objectEntries(value: unknown): RecordData[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function refId(value: unknown): string {
  return text(isRecord(value) ? value.$oid : value);
}

function recordId(entry: RecordData): string {
  return refId(entry._id) || text(entry.id) || text(entry.slug);
}

function number(value: unknown, allowDecimal = false): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    && value <= Number.MAX_SAFE_INTEGER && (allowDecimal || Number.isSafeInteger(value)) ? value : undefined;
}

function sortOrder(left: RecordData, right: RecordData): number {
  return (number(left.sort_order) ?? 0) - (number(right.sort_order) ?? 0);
}

function configuredCategories(files: ConfigFiles): InventoryCategory[] {
  if (files["item-categories.json"] === undefined) return defaultInventoryConfig.categories;
  const entries = namedRecords(files, "item-categories.json").sort(sortOrder);
  if (entries.length === 0) return defaultInventoryConfig.categories;
  const ids = new Set<string>();
  return entries.map((entry) => {
    const tag = typeof entry.tag === "string" ? entry.tag : text(entry.slug);
    const id = inventoryCategoryId(tag || text(entry.slug));
    if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(id) || ids.has(id)) {
      throw new StorageError("Теги категорий предметов должны быть допустимыми и уникальными.");
    }
    ids.add(id);
    let fields = defaultInventoryFields(id);
    if (entry.fields !== undefined) {
      if (!Array.isArray(entry.fields) || entry.fields.some((key) => typeof key !== "string" || !Object.hasOwn(inventoryFields, key))) {
        throw new StorageError(`Категория «${text(entry.name)}» содержит неизвестные поля предмета.`);
      }
      fields = [...new Set(entry.fields as InventoryFieldKey[])];
      if (!fields.includes("name")) fields.unshift("name");
      if (!fields.includes("description")) fields.push("description");
    }
    return { id, label: text(entry.name), fields };
  });
}

const weaponDamageKeys = ["slashing", "piercing", "bludgeoning"] as const;
type WeaponDamageKey = (typeof weaponDamageKeys)[number];
const attackDamageTypes = new Map<string, WeaponDamageKey>([
  ["blade", "slashing"], ["axe_edge", "slashing"], ["point", "piercing"], ["impact", "bludgeoning"],
]);

function weaponDamage(entry: RecordData, damageTypes: Map<string, string>): Partial<Pick<InventoryItem, WeaponDamageKey>> {
  const result: Partial<Pick<InventoryItem, WeaponDamageKey>> = {};
  const attackModes = [...objectEntries(entry.attacks), entry];
  for (const attack of attackModes) {
    for (const component of objectEntries(attack.damage)) {
      const slug = damageTypes.get(refId(component.damage_type_id)) ?? attackDamageTypes.get(text(attack.mode));
      const key = weaponDamageKeys.find((candidate) => candidate === slug);
      const amount = number(component.amount);
      if (key && amount !== undefined) result[key] = Math.max(result[key] ?? 0, amount);
    }
  }
  return result;
}

function templateLayering(value: unknown): InventoryTemplate["layering"] {
  if (!isRecord(value) || (value.position !== "under" && value.position !== "over")) return undefined;
  const ids = value.compatible_armor_type_ids;
  return {
    position: value.position,
    ...(Array.isArray(ids) ? { compatibleArmorTypeIds: ids.map(refId).filter(Boolean) } : {}),
  };
}

function templateDetails(entry: RecordData): NonNullable<InventoryItem["details"]> {
  const values: Partial<Record<InventoryDetailKey, unknown>> = {
    weaponGroup: typeof entry.item_category === "string" && inventoryCategoryId(entry.item_category) === "weapon" ? entry.category : undefined,
    hands: entry.hands,
    handling: entry.handling,
    reachSticks: entry.reach_sticks,
    rangeSticks: entry.range_without_range_penalty_sticks,
    armorType: refId(entry.armor_type_id) || undefined,
    protectionGrade: entry.kd_type,
    coverage: entry.coverage,
    raisedVisorCoverage: entry.raised_visor_coverage,
    material: entry.material,
    size: entry.size,
    mount: entry.mount,
    deployAsCover: entry.deploy_as_cover,
    volumeLiters: entry.volume_liters,
    capacityMagicBullets: entry.capacity_magic_bullets,
    unlimitedCapacity: entry.unlimited_capacity,
    efficiencyMultiplier: entry.efficiency_multiplier,
    maxQuantity: entry.max_quantity,
    beltSlots: entry.belt_slots,
    bonusActionUses: entry.bonus_action_uses,
  };
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => {
    const field = inventoryFields[key as InventoryDetailKey];
    if (field.type === "number") return number(value, field.allowDecimal) !== undefined;
    if (field.type === "checkbox") return typeof value === "boolean";
    return typeof value === "string";
  }));
}

export function parseInventoryConfig(files: ConfigFiles, damageTypes: RecordData[]): InventoryConfig {
  const armorTypes = namedRecords(files, "armor-types.json").sort((left, right) => (number(left.rank) ?? 0) - (number(right.rank) ?? 0));
  const buffs = parseItemBuffDefinitions(namedRecords(files, "buffs.json"));
  const alchemy = new Map(namedRecords(files, "alchemy-abilities.json").map((entry) => [recordId(entry), entry]));
  const damageSlugs = new Map(damageTypes.flatMap((entry) => {
    const id = recordId(entry);
    const slug = text(entry.slug);
    return id && slug ? [[id, slug] as const] : [];
  }));
  const config: InventoryConfig = {
    fields: {
      ...inventoryFields,
      armorType: {
        ...inventoryFields.armorType,
        options: [...inventoryFields.armorType.options, ...armorTypes.flatMap((entry) => {
          const value = recordId(entry);
          return value ? [{ value, label: text(entry.name) }] : [];
        })],
      },
    },
    categories: configuredCategories(files),
    templates: [],
    buffs,
    armorBuffs: armorTypes.flatMap((entry) => {
      const id = recordId(entry);
      return id ? [{
        id,
        rank: number(entry.rank) ?? 0,
        buffs: readItemBuffs(entry.modifiers ?? [], text(entry.name)),
      }] : [];
    }),
  };
  const categoryIds = new Set(config.categories.map(({ id }) => id));
  const categoriesConfigured = config.categories !== defaultInventoryConfig.categories;
  const templateIds = new Set<string>();

  function addTemplate(entry: RecordData, namespace: string) {
    const category = inventoryCategoryId(text(entry.item_category));
    if (!categoryIds.has(category)) {
      if (categoriesConfigured || !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(category)) {
        throw new StorageError(`Предмет «${text(entry.name)}» использует неизвестную категорию «${category}».`);
      }
      config.categories = [...config.categories, { id: category, label: category, fields: defaultInventoryFields(category) }];
      categoryIds.add(category);
    }
    const sourceId = recordId(entry);
    const id = sourceId && sourceId.length <= 100
      ? sourceId
      : createHash("sha256").update(JSON.stringify([namespace, entry.name])).digest("hex");
    if (templateIds.has(id)) throw new StorageError("Идентификаторы шаблонов предметов должны быть уникальными.");
    templateIds.add(id);

    const quality = number(entry.quality ?? entry.base_quality);
    const { id: _id, ...defaults } = createInventoryItem(id, config, category);
    const description = entry.rich_description ?? entry.description;
    const abilityDescriptions = Array.isArray(entry.ability_ids)
      ? entry.ability_ids.map((abilityId) => alchemy.get(refId(abilityId))?.rich_description)
        .filter((value): value is string => typeof value === "string" && value.trim() !== "").join("\n\n")
      : "";
    const details = templateDetails(entry);
    const layering = templateLayering(entry.layering);
    if (layering) details.armorLayer = layering.position;
    const item: InventoryTemplate["item"] = {
      ...defaults,
      ...weaponDamage(entry, damageSlugs),
      name: text(entry.name),
      weight: number(entry.weight, true) ?? defaults.weight,
      quality: (quality === undefined ? undefined : itemQualities[quality]) ?? defaults.quality,
      armorClass: number(entry.kd ?? entry.helmet_kd ?? entry.armorClass) ?? defaults.armorClass,
      severity: number(entry.severity) ?? defaults.severity,
      cooldown: number(entry.cooldown) ?? defaults.cooldown,
      axeBlade: objectEntries(entry.attacks).some((attack) => attack.mode === "axe_edge"),
      description: typeof description === "string" ? description : abilityDescriptions,
      buffs: readItemBuffs(entry.modifiers ?? [], text(entry.name)),
      ...(entry.ignores_armor_type_penalties === true ? { ignoresArmorTypePenalties: true } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    };
    config.templates.push({
      id,
      item,
      ...(layering ? { layering } : {}),
      ...(number(entry.quality) === undefined ? {} : { explicitQuality: true }),
    });
  }

  for (const filename of inventoryCatalogFiles) {
    for (const entry of namedRecords(files, filename).sort(sortOrder)) {
      addTemplate(entry, filename);
      for (const ammo of objectEntries(entry.ammunition)) {
        if (text(ammo.name)) addTemplate(ammo, `${filename}:${recordId(entry) || text(entry.name)}`);
      }
    }
  }
  return config;
}
