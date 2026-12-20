export type DamageDefense = "body" | "mental" | "none";
export type StatusEffect = { id: string; level: number };
export type DamageCondition = { condition: string; multiplier: number; raceIds?: string[] };

export interface EffectCheck {
  attribute: string;
  threshold: number | string;
  modifiers: { condition: string; value: number }[];
}

export type EffectTrigger =
  | { kind: "per_damage"; damage: number; levels: number; actionTotal: boolean }
  | { kind: "damage_thresholds"; thresholds: { damage: number; level: number }[] }
  | { kind: "max_health_percent"; percent: number; headOnly: boolean; levels: number | string }
  | { kind: "attribute_roll"; levels: number; check: EffectCheck };

export interface DamageType {
  id: string;
  name: string;
  description: string;
  category: string;
  defense: DamageDefense;
  armorMultiplier: number;
  maximumHealth: boolean;
  bypassModifiers: boolean;
  modifiers: DamageCondition[];
  conversions: Record<string, DamageConversion>;
  effect?: {
    id: string;
    trigger: EffectTrigger;
    stacks: boolean;
    accumulationCheck?: EffectCheck;
    applicationCheck?: EffectCheck;
    modifiers: DamageCondition[];
  };
  traumaEffects: string[];
}

export type DamageConversion = { typeId: string; multiplier: number };

export interface DamageArmor {
  id: string;
  slug: string;
  name: string;
  rank: number;
  postMultiplier: number;
  excludedTypes: string[];
  conversion?: DamageConversion & { fromId: string };
}

export interface DamageEffect {
  id: string;
  name: string;
  description: string;
  instant: boolean;
  trauma?: { percent?: number; inclusive: boolean; painPoint: boolean; attribute: string };
  levels: {
    level: number;
    description: string;
    statModifiers: Record<string, { value: number; roll: number }>;
    movementMultiplier: number;
    combatDisadvantage: boolean;
    rollRange?: { min?: number; max?: number };
    extraDamageFraction?: number;
    additionalEffects: StatusEffect[];
  }[];
}

export interface DamageConfig {
  types: DamageType[];
  armor: DamageArmor[];
  effects: DamageEffect[];
  headshot?: { label: string; description: string };
  conditionLabels: Record<string, string>;
  elementRules: {
    raceId: string;
    typeIds: string[];
    ownMultiplier: number;
  }[];
}
