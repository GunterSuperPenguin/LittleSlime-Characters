import { getArmorTypeBuffs, getItemBuffs } from "./item-buffs";
import type { ItemArmorBuffs, ItemBuff } from "../../models/item-buff";
import { inventoryCategoryId, type InventoryConfig } from "./inventory-config";
import type { Character } from "../../models/character";
import type { InventoryItem } from "../../models/inventory";

type ActiveItemBuff = ItemBuff & { target: string; label: string; itemName: string };
export type BuffModifier = Pick<ActiveItemBuff, "target" | "label" | "operation" | "value">;

export function equippedItemBuffs(inventory: Character["inventory"], config: InventoryConfig): ActiveItemBuff[] {
  const definitions = new Map(config.buffs.map((buff) => [buff.slug, buff]));
  const armorTypes = new Map(config.armorBuffs.map((armor) => [armor.id, armor]));
  const active: ActiveItemBuff[] = [];
  let armor: { type: ItemArmorBuffs; item: InventoryItem } | undefined;

  function addBuffs(buffs: readonly ItemBuff[], itemName: string) {
    for (const buff of buffs) {
      const definition = definitions.get(buff.tag);
      if (!definition?.operations.includes(buff.operation) || buff.conditions?.length) continue;
      if (definition.allowedStats.length && (!buff.stat || !definition.allowedStats.includes(buff.stat)
        || (buff.statChoices?.length && !buff.statChoices.includes(buff.stat)))) continue;
      active.push({ ...buff, target: definition.target, label: definition.name, itemName });
    }
  }

  for (const item of inventory) {
    if (!item.equipped) continue;
    addBuffs(getItemBuffs(item, config), item.name);
    const armorType = item.details?.armorType;
    if (inventoryCategoryId(item.category) !== "armor" || typeof armorType !== "string") continue;
    const type = armorTypes.get(armorType);
    if (type && (!armor || type.rank > armor.type.rank)) armor = { type, item };
  }
  if (armor) addBuffs(getArmorTypeBuffs(armor.item, config, armor.type), armor.item.name);
  return active;
}

export function applyItemBuffNumber(base: number, buffs: readonly BuffModifier[], target: string): number;
export function applyItemBuffNumber(base: number | null, buffs: readonly BuffModifier[], target: string): number | null;
export function applyItemBuffNumber(base: number | null, buffs: readonly BuffModifier[], target: string): number | null {
  let total = base;
  let override: number | undefined;
  for (const { target: buffTarget, operation, value } of buffs) {
    if (target !== buffTarget || value === undefined || operation === "disadvantage") continue;
    if (operation === "set") {
      override = value;
    } else if (total !== null) {
      const next = operation === "add" ? total + value : total * value;
      if (Number.isFinite(next)) total = next;
    }
  }
  return override ?? total;
}

export function describeCombatBuffs(buffs: readonly BuffModifier[]) {
  const combat = new Map<string, BuffModifier[]>();
  for (const buff of buffs) {
    if (buff.target !== "attacks_per_action" && (buff.target === "stat_roll" || !buff.target.endsWith("_roll"))) continue;
    const group = combat.get(buff.target);
    if (group) group.push(buff);
    else combat.set(buff.target, [buff]);
  }
  return [...combat].flatMap(([key, modifiers]) => {
    const label = modifiers[0].label;
    const result: { key: string; label: string; value: number | "disadvantage" }[] = [];
    if (modifiers.some(({ value }) => value !== undefined)) {
      result.push({ key, label, value: applyItemBuffNumber(0, modifiers, key) });
    }
    if (modifiers.some(({ operation }) => operation === "disadvantage")) {
      result.push({ key: `${key}:disadvantage`, label, value: "disadvantage" });
    }
    return result;
  });
}
