export const itemBuffOperations = ["add", "multiply", "set", "disadvantage"] as const;
export const itemBuffConditionOperators = ["eq", "ne", "lt", "lte", "gt", "gte"] as const;
export const maxItemBuffs = 100;

export type ItemBuffOperation = (typeof itemBuffOperations)[number];

export interface ItemBuffCondition {
  stat: string;
  operator: (typeof itemBuffConditionOperators)[number];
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
