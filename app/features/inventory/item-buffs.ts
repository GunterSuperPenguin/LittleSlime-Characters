import { attributeDefinitions, skillGroups } from "../../models/character";
import type { InventoryItem } from "../../models/inventory";
import type { ItemArmorBuffs, ItemBuff } from "../../models/item-buff";

export const itemBuffStatLabels: Record<string, string> = Object.fromEntries(
  [...attributeDefinitions, ...skillGroups.flatMap(({ skills }) => [...skills])].map(({ key, label }) => [
    key === "strength" ? "power" : key === "constitution" ? "body_type" : key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
    label,
  ]),
);

export function getItemBuffs(item: InventoryItem, config: {
  templates: readonly { id: string; item: Pick<InventoryItem, "buffs"> }[];
}): ItemBuff[] {
  return item.buffs ?? config.templates.find(({ id }) => id === item.templateId)?.item.buffs ?? [];
}

export function getArmorTypeBuffs(item: InventoryItem, config: {
  templates: readonly { id: string; item: Pick<InventoryItem, "ignoresArmorTypePenalties"> }[];
}, type: ItemArmorBuffs | undefined): ItemBuff[] {
  if (!type) return [];
  const ignoresPenalties = item.ignoresArmorTypePenalties
    ?? config.templates.find(({ id }) => id === item.templateId)?.item.ignoresArmorTypePenalties
    ?? false;
  return ignoresPenalties
    ? type.buffs.filter(({ operation, value }) => operation === "add" && (value ?? 0) >= 0)
    : type.buffs;
}
