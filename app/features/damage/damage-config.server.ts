import type {
  DamageArmor,
  DamageCondition,
  DamageConfig,
  DamageConversion,
  DamageEffect,
  DamageType,
  EffectCheck,
  EffectTrigger,
} from "./damage-config";
import { isRecord, StorageError } from "../../server/storage/storage-json.server";

type RecordData = Record<string, unknown>;

const record = (value: unknown) => isRecord(value) ? value : {};
const records = (value: unknown) => Array.isArray(value) ? value.filter(isRecord) : [];
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const description = (entry: RecordData) => text(entry.rich_description ?? entry.description).replaceAll("\\r\\n", "\n");
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : undefined;
const multiplier = (value: unknown) => Math.max(0, number(value) ?? 1);
const positiveInteger = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
const formula = (value: unknown) => number(value) ?? (text(value) || undefined);
const ref = (value: unknown) => text(isRecord(value) ? value.$oid : value);
const refs = (value: unknown) => Array.isArray(value) ? value.map(ref).filter(Boolean) : [];
const id = (entry: RecordData) => ref(entry._id) || text(entry.id) || text(entry.slug) || text(entry.name);

function check(value: unknown): EffectCheck | undefined {
  const entry = record(value);
  const attribute = text(entry.attribute);
  const threshold = formula(entry.threshold_formula ?? entry.threshold);
  if (!attribute || threshold === undefined || entry.operator !== "lt") return undefined;
  return { attribute, threshold, modifiers: records(entry.roll_modifiers).flatMap((modifier) => {
    const condition = text(modifier.condition);
    const value = number(modifier.value);
    return condition && value !== undefined ? [{ condition, value }] : [];
  }) };
}

function conditions(value: unknown): DamageCondition[] {
  return records(value).flatMap((entry) => {
    const condition = text(entry.condition);
    return condition ? [{ condition, multiplier: multiplier(entry.multiplier), raceIds: refs(entry.race_ids) }] : [];
  });
}

function trigger(entry: RecordData): EffectTrigger | undefined {
  const levels = positiveInteger(entry.levels);
  const damage = positiveInteger(entry.damage);
  const percent = number(entry.percent);
  const roll = check(entry);
  switch (entry.kind) {
    case "per_damage":
      if (damage && levels) return { kind: entry.kind, damage, levels, actionTotal: entry.damage_scope === "action_total" };
      break;
    case "damage_thresholds": {
      const thresholds = records(entry.thresholds).flatMap((tier) => {
        const damage = positiveInteger(tier.damage);
        const level = positiveInteger(tier.level);
        return damage && level ? [{ damage, level }] : [];
      }).sort((a, b) => a.damage - b.damage);
      return { kind: entry.kind, thresholds };
    }
    case "max_health_percent": {
      const severity = formula(entry.levels_formula ?? levels);
      if (percent !== undefined && severity !== undefined) {
        return { kind: entry.kind, percent, headOnly: entry.hit_location === "head", levels: severity };
      }
      break;
    }
    case "attribute_roll":
      if (roll && levels) return { kind: entry.kind, check: roll, levels };
      break;
  }
}

function conversion(entry: RecordData, typeField: string): DamageConversion | undefined {
  const typeId = ref(entry[typeField]);
  return typeId ? { typeId, multiplier: multiplier(entry.multiplier) } : undefined;
}

function readEffect(entry: RecordData): DamageEffect {
  const settings = record(entry.trigger);
  const alternatives = records(settings.alternatives);
  const traumaHealth = alternatives.find((rule) => rule.kind === "max_health_percent");
  const traumaAttribute = text(settings.severity_roll_attribute);
  return {
    id: id(entry),
    name: text(entry.name),
    description: description(records(entry.levels).find(({ level }) => level === 0) ?? entry),
    instant: settings.duration === "instant",
    ...(settings.kind === "attack_trauma" && traumaAttribute ? { trauma: {
      attribute: traumaAttribute,
      percent: number(traumaHealth?.percent),
      inclusive: traumaHealth?.operator === "gte",
      painPoint: alternatives.some(({ kind }) => kind === "pain_point_hit"),
    } } : {}),
    levels: records(entry.levels).flatMap((tier) => {
      const level = number(tier.level);
      if (!level || !Number.isSafeInteger(level)) return [];
      const roll = record(tier.roll_range);
      return [{
        level,
        description: description(tier),
        statModifiers: Object.fromEntries(Object.entries(record(tier.stat_modifiers)).flatMap(([stat, raw]) => {
          const modifier = record(raw);
          const value = number(modifier.value) ?? 0;
          const roll = number(modifier.roll) ?? 0;
          return value || roll ? [[stat, { value, roll }]] : [];
        })),
        movementMultiplier: multiplier(tier.movement_multiplier),
        combatDisadvantage: Array.isArray(tier.disadvantage_rolls)
          && tier.disadvantage_rolls.some((target) => target === "combat" || target === "all"),
        ...(tier.roll_range ? { rollRange: { min: number(roll.minimum), max: number(roll.maximum) } } : {}),
        extraDamageFraction: number(tier.extra_damage_fraction),
        additionalEffects: records(tier.additional_status_effects).flatMap((effect) => {
          const id = ref(effect.effect_id);
          const level = positiveInteger(effect.levels);
          return id && level ? [{ id, level }] : [];
        }),
      }];
    }).sort((a, b) => a.level - b.level),
  };
}

export function parseDamageConfig(
  damageTypes: RecordData[], effects: RecordData[], armorTypes: RecordData[], overrides: unknown,
): DamageConfig {
  if (overrides !== undefined && !isRecord(overrides)) {
    throw new StorageError("Файл damage-rules.json должен содержать объект конфигурации.");
  }
  const settings = record(overrides);
  const typeOverrides = record(settings.types);
  const headshot = record(settings.headshot);
  return {
    ...(text(headshot.label) ? { headshot: { label: text(headshot.label), description: description(headshot) } } : {}),
    conditionLabels: Object.fromEntries(Object.entries(record(settings.condition_labels)).flatMap(([key, label]) =>
      typeof label === "string" ? [[key, label]] : []
    )),
    elementRules: records(settings.element_rules).flatMap((rule) => {
      const raceId = ref(rule.race_id);
      const typeIds = refs(rule.damage_type_ids);
      return raceId && typeIds.length ? [{ raceId, typeIds, ownMultiplier: multiplier(rule.own_element_multiplier) }] : [];
    }),
    types: damageTypes.map((entry): DamageType => {
      const override = Object.hasOwn(typeOverrides, id(entry)) ? record(typeOverrides[id(entry)]) : {};
      const armorMultiplier = multiplier(entry.armor_multiplier);
      const category = text(entry.category);
      const defense = override.defense;
      const link = record(entry.status_effect);
      const effectId = ref(link.effect_id);
      const effectTrigger = record(link.trigger);
      const parsed = trigger(effectTrigger);
      return {
        id: id(entry), name: text(entry.name), description: description(entry), category, armorMultiplier,
        defense: defense === "body" || defense === "mental" || defense === "none"
          ? defense : armorMultiplier > 0 ? "body" : entry.mental_armor_flag === true ? "mental" : "none",
        maximumHealth: override.health_pool === "maximum",
        bypassModifiers: override.bypass_modifiers === true,
        modifiers: conditions(entry.damage_modifiers),
        conversions: Object.fromEntries(Object.entries(record(entry.armor_conversions)).flatMap(([key, value]) => {
          const parsed = conversion(record(value), "damage_type_id");
          return parsed ? [[key, parsed]] : [];
        })),
        ...(effectId && parsed ? { effect: {
          id: effectId,
          trigger: parsed,
          stacks: effectTrigger.stacks !== false,
          applicationCheck: check(effectTrigger.application_check),
          accumulationCheck: check(effectTrigger.accumulation_check),
          modifiers: conditions(effectTrigger.effect_modifiers),
        } } : {}),
        traumaEffects: refs(entry.additional_status_effect_ids),
      };
    }),
    armor: armorTypes.map((entry): DamageArmor => {
      const rules = record(entry.damage_rules);
      const rule = record(rules.slashing_conversion);
      const parsed = conversion(rule, "to_damage_type_id");
      const fromId = ref(rule.from_damage_type_id);
      return {
        id: id(entry), slug: text(entry.slug), name: text(entry.name), rank: number(entry.rank) ?? 0,
        postMultiplier: multiplier(rules.post_kd_multiplier),
        excludedTypes: refs(rules.exclude_damage_type_ids),
        ...(parsed && fromId ? { conversion: { ...parsed, fromId } } : {}),
      };
    }),
    effects: effects.map(readEffect),
  };
}
