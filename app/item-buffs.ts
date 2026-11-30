import { ATTRIBUTES, SKILL_GROUPS, type InventoryItem } from "./model";

export const ITEM_BUFF_OPERATIONS = ["add", "multiply", "set", "disadvantage"] as const;
export const ITEM_BUFF_CONDITION_OPERATORS = ["eq", "ne", "lt", "lte", "gt", "gte"] as const;
export const MAX_ITEM_BUFFS = 100;

export type ItemBuffOperation = (typeof ITEM_BUFF_OPERATIONS)[number];

export interface ItemBuffCondition {
  stat: string;
  operator: (typeof ITEM_BUFF_CONDITION_OPERATORS)[number];
  value: number | boolean | string;
}

export interface ItemBuff {
  tag: string;
  operation: ItemBuffOperation;
  value?: number;
  stat?: string;
  statChoices?: string[];
  conditions?: ItemBuffCondition[];
}

export interface ItemBuffDefinition {
  slug: string;
  name: string;
  target: string;
  operations: ItemBuffOperation[];
  allowedStats: string[];
}

export interface ItemArmorBuffs {
  id: string;
  rank: number;
  buffs: ItemBuff[];
}

export const ITEM_BUFF_STAT_LABELS: Record<string, string> = Object.fromEntries(
  [...ATTRIBUTES, ...SKILL_GROUPS.flatMap(({ skills }) => [...skills])].map(({ key, label }) => [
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
