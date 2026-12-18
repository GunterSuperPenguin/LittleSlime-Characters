import { randomUUID } from "node:crypto";
import {
  createInventoryItem,
  defaultInventoryConfig,
  type InventoryConfig,
} from "../../features/inventory/inventory-config";
import { inventoryFields, itemQualities, type InventoryItem } from "../../models/inventory";
import { itemBuffStatLabels } from "../../features/inventory/item-buffs";
import { maxItemBuffs, type ItemBuff } from "../../models/item-buff";
import { itemBuffMatchesDefinition } from "../../features/inventory/item-buffs.server";
import type { AttributeKey, SkillKey } from "../../models/character";
import { isRecord, StorageError } from "../storage/storage-json.server";

// The desktop helper stored scores and item modifier targets as indices into the same list.
export const legacyScoreKeys = [
  "strength", "athletics", "dexterity", "acrobatics", "sleightOfHand", "stealth", "constitution",
  "intelligence", "magic", "religion", "nature", "history", "investigation", "technology",
  "wisdom", "medicine", "perception", "insight", "survival", "animalHandling",
  "charisma", "deception", "intimidation", "performance", "persuasion", "charm",
  "immunity", "balance", "resistance", "tempering",
] as const satisfies readonly (AttributeKey | SkillKey)[];

const legacyCombatModifiers = [
  ["attack_roll", "Ролл атаки"], ["block_roll", "Ролл блока"], ["dodge_roll", "Ролл уворота"],
  ["counteraction_roll", "Ролл контрдействия"], ["fist_attack_roll", "Ролл атаки кулаками"],
  ["ranged_attack_roll", "Ролл дальнобойной атаки"], ["carry_weight", "Грузоподъёмность"],
  ["max_health", "Максимальное здоровье"], ["mental_kd", "Ментальное КД"], ["move_sticks", "Дальность хода"],
  ["actions", "Действия"], ["counter_actions", "Контрдействия"], ["bullet_magic", "Магические пули"],
  ["magic_roll", "Магический ролл"],
] as const;

const legacyQualityMultipliers = [1, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const maxItems = 10_000;

function numericValue(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim()
    ? Number(value.trim().replace(",", "."))
    : NaN;
  return Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : undefined;
}

function integerAmount(value: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.round(value)));
}

function limitText(value: string, limit: number): string {
  return value.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "");
}

function itemStat(key: string) {
  if (key === "strength") return "power";
  if (key === "constitution") return "body_type";
  return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function importBuffs(value: unknown, config: InventoryConfig, details: string[]): ItemBuff[] {
  if (!Array.isArray(value)) return [];
  const buffs: ItemBuff[] = [];

  function add(target: string, amount: number, label: string, stat?: string) {
    if (amount === 0) return;
    const candidate: ItemBuff = { tag: "", operation: "add", value: amount, ...(stat ? { stat } : {}) };
    const definition = config.buffs.find((entry) => entry.target === target && itemBuffMatchesDefinition(candidate, entry));
    if (definition && buffs.length < maxItemBuffs && Math.abs(amount) <= Number.MAX_SAFE_INTEGER) {
      buffs.push({ ...candidate, tag: definition.slug });
    } else {
      details.push(`${label}: ${amount}`);
    }
  }

  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const position = numericValue(entry.SelectedIndex);
    const rawValue = numericValue(entry.AddValue);
    const rawRoll = numericValue(entry.AddRoll);
    const value = Math.trunc(numericValue(entry.WholeAddValue) ?? rawValue ?? 0);
    const roll = Math.trunc(numericValue(entry.WholeAddRoll) ?? rawRoll ?? 0);
    if (position === undefined || !Number.isInteger(position) || position < 0) {
      if (value !== 0 || roll !== 0) details.push(`Бонус без параметра: значение ${value}, ролл ${roll}`);
      continue;
    }

    const score = legacyScoreKeys[position];
    const combat = legacyCombatModifiers[position - legacyScoreKeys.length];
    const stat = score && itemStat(score);
    const label = stat ? itemBuffStatLabels[stat] : combat?.[1] ?? `Бонус №${position}`;
    if (stat) {
      add("stat_value", value, label, stat);
      add("stat_roll", roll, `${label} (ролл)`, stat);
    } else if (combat?.[0] === "magic_roll") {
      add(combat[0], value + roll, label);
    } else if (combat) {
      add(combat[0], value, label);
      if (roll !== 0) details.push(`${label} (дополнительный ролл): ${roll}`);
    } else if (value !== 0 || roll !== 0) {
      details.push(`${label}: значение ${value}, ролл ${roll}`);
    }
    if ((rawValue !== undefined && rawValue !== value) || (rawRoll !== undefined && rawRoll !== roll)) {
      details.push(`${label} до округления: значение ${rawValue ?? value}, ролл ${rawRoll ?? roll}`);
    }
  }
  return buffs;
}

export function convertLegacyInventory(value: unknown, config: InventoryConfig = defaultInventoryConfig): InventoryItem[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw new StorageError("Некорректный список предметов в старом архиве.");

  const templateCategories = new Map(config.templates.map(({ item }) => [item.name.toLowerCase(), item.category]));
  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new StorageError("Некорректный предмет в старом архиве.");
    const name = limitText(typeof entry.Name === "string" ? entry.Name.trim() : "", inventoryFields.name.maxLength)
      || `Предмет ${index + 1}`;
    const oldQuality = typeof entry.Quality === "string" ? entry.Quality.trim() : "";
    const quality = inventoryFields.quality.options.find(({ label, value }) =>
      label.toLowerCase() === oldQuality.toLowerCase() || value.toLowerCase() === oldQuality.toLowerCase())?.value ?? "None";
    const multiplier = legacyQualityMultipliers[itemQualities.indexOf(quality)];
    const quantity = Math.max(1, integerAmount(numericValue(entry.Count) ?? 1));
    const totalWeight = Math.max(0, numericValue(entry.Weight) ?? 0);
    const severity = integerAmount(numericValue(entry.Severity) ?? 0);
    const oldSeverityDamage = numericValue(entry.DamageSeverity) ?? 0;
    // The old file recorded damage after applying quality and added heaviness to crushing.
    const slashing = integerAmount((numericValue(entry.Chopping) ?? numericValue(entry.WholeChopping) ?? 0) / multiplier);
    const piercing = integerAmount((numericValue(entry.Stabbing) ?? numericValue(entry.WholeStabbing) ?? 0) / multiplier);
    const bludgeoning = integerAmount(((numericValue(entry.Crushing) ?? numericValue(entry.WholeCrushing) ?? 0) - oldSeverityDamage) / multiplier);
    const oldArmorClass = numericValue(entry.KD);
    const armorClass = integerAmount(Math.trunc(numericValue(entry.WholeKD) ?? oldArmorClass ?? 0));
    const body = entry.CountKD !== false;
    const head = entry.CountKDHelmet === true;
    const templateCategory = templateCategories.get(name.toLowerCase());
    let category = "gear";
    if (armorClass > 0) {
      if (body) category = templateCategory === "shield" || /(?:^|\s)щит(?:\s|$)/iu.test(name) ? "shield" : "armor";
      else if (head) category = "helmet";
    } else if (slashing || piercing || bludgeoning || severity) {
      category = templateCategory === "consumables" ? "consumables" : "weapon";
    } else if (templateCategory) {
      category = templateCategory;
    }

    const notes: string[] = [];
    if (oldQuality && quality === "None" && !/^(?:нет|none)$/i.test(oldQuality)) notes.push(`Качество: ${oldQuality}`);
    if (entry.CountWeight === false && totalWeight > 0) notes.push(`Вес без учёта нагрузки: ${totalWeight / quantity} за единицу`);
    if (armorClass > 0 && body && head) notes.push(`КД головы в старой версии: +${armorClass}`);
    if (armorClass > 0 && !body && !head) notes.push(`КД не учитывался: ${armorClass}`);
    if (oldArmorClass !== undefined && oldArmorClass !== armorClass) notes.push(`КД до округления: ${oldArmorClass}`);

    const buffs = importBuffs(entry.Baffs, config, notes);
    const description = typeof entry.Description === "string" ? entry.Description.replace(/\r\n?/g, "\n").trim() : "";
    const legacyNotes = notes.length ? ["**Данные старой версии**", ...notes.map((line) => `- ${line}`)].join("\n") : "";
    const maxLength = inventoryFields.description.maxLength;
    const available = Math.max(0, maxLength - legacyNotes.length - (legacyNotes && description ? 2 : 0));
    return {
      ...createInventoryItem(randomUUID(), config, category),
      name,
      quantity,
      weight: entry.CountWeight === false ? 0 : totalWeight / quantity,
      quality,
      equipped: entry.Equipped !== false,
      description: limitText([limitText(description, available), legacyNotes].filter(Boolean).join("\n\n"), maxLength),
      armorClass,
      slashing,
      piercing,
      bludgeoning,
      severity,
      axeBlade: /топорное\s+лезвие/iu.test(description),
      ...(buffs.length ? { buffs } : {}),
    };
  });
}
