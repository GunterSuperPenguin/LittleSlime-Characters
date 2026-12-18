import { evaluateConfiguredFormula } from "../character/bonus-rules";
import type { ConfigIdentity } from "../../config/config";
import type {
  DamageArmor,
  DamageCondition,
  DamageConfig,
  DamageEffect,
  DamageType,
  EffectCheck,
  EffectTrigger,
  StatusEffect,
} from "./damage-config";
import { inventoryCategoryId } from "../inventory/inventory-config";
import { attributeDefinitions, skillGroups } from "../../models/character";
import type { InventoryItem } from "../../models/inventory";

export type DamageInput = { typeId: string; amount: number; ownElement?: boolean };

export interface DamageTarget {
  race?: ConfigIdentity;
  armor?: DamageArmor;
  bodyAc: number;
  headAc: number;
  mentalAc: number;
  maxHealth: number;
  effects: readonly StatusEffect[];
}

export interface DamageOptions {
  headshot: boolean;
  weaponSeverity: number;
  painPoint: boolean;
  conditions: ReadonlySet<string>;
  rolls: Readonly<Partial<Record<string, number>>>;
}

const attributeLabels = new Map<string, string>([["body_type", "Телосложение"], ["power", "Сила"]]);
for (const { key, label } of [...attributeDefinitions, ...skillGroups.flatMap(({ skills }) => [...skills])]) {
  attributeLabels.set(key, label);
  attributeLabels.set(key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), label);
}

export function damageAttributeLabel(attribute: string): string {
  return attributeLabels.get(attribute) ?? attribute;
}

export function findDamageArmor(config: DamageConfig, inventory: readonly InventoryItem[], headshot: boolean) {
  const category = headshot ? "helmet" : "armor";
  let strongest: DamageArmor | undefined;
  for (const item of inventory) {
    if (!item.equipped || inventoryCategoryId(item.category) !== category) continue;
    const armorType = item.details?.armorType ?? (headshot ? item.details?.protectionGrade : undefined);
    const armor = config.armor.find(({ id, slug }) => armorType === id || (slug && armorType === slug));
    if (armor && (!strongest || armor.rank > strongest.rank)) strongest = armor;
  }
  return strongest;
}

export function elementRule(config: DamageConfig, race: DamageTarget["race"], typeId: string) {
  return config.elementRules.find((rule) => race?.aliases.includes(rule.raceId) && rule.typeIds.includes(typeId));
}

function matches(condition: DamageCondition, target: DamageTarget, options: DamageOptions) {
  return condition.condition === "target_race"
    ? condition.raceIds?.some((id) => target.race?.aliases.includes(id))
    : options.conditions.has(condition.condition);
}

function multiplyStep(value: number, factor: number) {
  const divisor = 1 / factor;
  if (divisor > 1 && Number.isInteger(divisor)) return `⌊${value} ÷ ${divisor}⌋`;
  return factor < 1 ? `⌊${value} × ${factor}⌋` : `${value} × ${factor}`;
}

function damageComponent(config: DamageConfig, input: DamageInput, type: DamageType, target: DamageTarget, options: DamageOptions) {
  const steps: string[] = [];
  let damage = input.amount;
  const scale = (factor: number, label: string) => {
    if (factor === 1) return;
    const expression = multiplyStep(damage, factor);
    damage *= factor;
    if (factor < 1) damage = Math.floor(damage);
    steps.push(`${label}: ${expression} = ${damage}`);
  };

  let resultType = type;
  if (!type.bypassModifiers) {
    if (type.defense !== "mental") {
      const element = input.ownElement && elementRule(config, target.race, type.id);
      const racialFactor = type.category === "physical" ? target.race?.physicalDamageMultiplier
        : type.category === "magical" ? target.race?.magicalDamageMultiplier : undefined;
      scale(element ? element.ownMultiplier : racialFactor ?? 1, target.race?.name ?? "Раса");
    }
    for (const modifier of type.modifiers) {
      if (matches(modifier, target, options)) {
        scale(modifier.multiplier, config.conditionLabels[modifier.condition] ?? modifier.condition);
      }
    }

    const armor = type.defense === "body" ? target.armor : undefined;
    const conversion = armor && (Object.hasOwn(type.conversions, armor.slug)
      ? type.conversions[armor.slug] : armor.conversion?.fromId === type.id ? armor.conversion : undefined);
    const converted = conversion && config.types.find(({ id }) => id === conversion.typeId);
    if (armor && conversion && converted) {
      scale(conversion.multiplier, armor.name);
      steps.push(`${type.name} → ${converted.name}`);
      resultType = converted;
    }
    if (type.defense !== "none") {
      const mental = type.defense === "mental";
      const ac = mental ? target.mentalAc : options.headshot ? target.headAc : target.bodyAc;
      const defense = mental ? ac : Math.floor(ac * type.armorMultiplier);
      const label = mental ? "Ментальное КД" : options.headshot ? "КД головы" : "КД тела";
      const adjusted = Math.max(0, damage - defense);
      const defenseStep = mental || type.armorMultiplier === 1 ? defense : `${multiplyStep(ac, type.armorMultiplier)}`;
      steps.push(`${label}: ${damage} − ${defenseStep} = ${adjusted}`);
      damage = adjusted;
    }
    if (armor && !converted && !armor.excludedTypes.includes(type.id)) scale(armor.postMultiplier, armor.name);
  }

  const finalDamage = Math.floor(damage);
  if (finalDamage !== damage) steps.push(`⌊${damage}⌋ = ${finalDamage}`);
  return { type, resultType, damage: finalDamage, steps };
}

function effectLevel(trigger: EffectTrigger, damage: number, target: DamageTarget, options: DamageOptions) {
  switch (trigger.kind) {
    case "per_damage":
      return { level: Math.floor(damage / trigger.damage) * trigger.levels,
        calculation: `⌊${damage} ÷ ${trigger.damage}⌋ × ${trigger.levels}` };
    case "damage_thresholds": {
      const threshold = trigger.thresholds.filter((tier) => damage >= tier.damage).at(-1);
      return { level: threshold?.level ?? 0,
        calculation: threshold ? `${damage} ≥ ${threshold.damage}` : `${damage} < ${trigger.thresholds[0]?.damage ?? 0}` };
    }
    case "max_health_percent": {
      if (trigger.headOnly && !options.headshot) return { level: 0, calculation: "Требуется попадание в голову" };
      const minimum = target.maxHealth * trigger.percent / 100;
      const eligible = target.maxHealth > 0 && damage >= minimum;
      const formula = evaluateConfiguredFormula(trigger.levels, { weapon_severity: options.weaponSeverity });
      return { level: eligible && Number.isFinite(formula) ? Math.floor(formula) : 0,
        calculation: `${damage} ${eligible ? "≥" : "<"} ${minimum} (${trigger.percent}% от ${target.maxHealth} ХП)`
          + (eligible && typeof trigger.levels === "string"
            ? `, ${trigger.levels.replaceAll("weapon_severity", String(options.weaponSeverity))} = ${formula}` : "") };
    }
    case "attribute_roll":
      return { level: trigger.levels, calculation: "Проверка броска" };
  }
}

export function calculateDamage(config: DamageConfig, input: readonly DamageInput[], target: DamageTarget, options: DamageOptions) {
  const components = input.flatMap((entry) => {
    const type = config.types.find(({ id }) => id === entry.typeId);
    return type && Number.isSafeInteger(entry.amount) && entry.amount > 0
      ? [damageComponent(config, entry, type, target, options)] : [];
  });
  const baseDamage = components.reduce((total, row) => total + (row.type.maximumHealth ? 0 : row.damage), 0);
  const maxHealthLoss = components.reduce((total, row) => total + (row.type.maximumHealth ? row.damage : 0), 0);
  const effects = new Map(target.effects.map(({ id, level }) => [id, level]));
  const outcomes: { effect: DamageEffect; level: number; calculation: string }[] = [];
  const pendingRolls = new Set<string>();
  const actionTotals = new Map<string, number>();
  let extraDamage = 0;

  function passes(check: EffectCheck, level: number) {
    const threshold = evaluateConfiguredFormula(check.threshold, { effect_level: level });
    const roll = Object.hasOwn(options.rolls, check.attribute) ? options.rolls[check.attribute] : undefined;
    const adjustment = check.modifiers.reduce((sum, { condition, value }) =>
      sum + (options.conditions.has(condition) ? value : 0), 0);
    const label = damageAttributeLabel(check.attribute);
    if (!Number.isFinite(threshold)) return { success: false, note: `${label}: некорректный порог` };
    if (roll === undefined) {
      pendingRolls.add(check.attribute);
      return { success: false, note: `${label} < ${threshold} · требуется бросок` };
    }
    const result = roll + adjustment;
    return { success: result < threshold,
      note: `${label}: ${roll}${adjustment ? ` ${adjustment > 0 ? "+" : "−"} ${Math.abs(adjustment)} = ${result}` : ""} ${result < threshold ? "<" : "≥"} ${threshold}` };
  }

  function applyEffect(effect: DamageEffect, levels: number, stacks: boolean, calculation: string, damage = baseDamage) {
    if (levels <= 0) return;
    const previous = Math.max(0, effects.get(effect.id) ?? 0);
    const requested = stacks ? previous + levels : Math.max(previous, levels);
    const tier = effect.levels.filter(({ level }) => level > 0 && level <= (effect.instant ? levels : requested)).at(-1);
    if (!tier) return;
    const cap = tier.level < requested && !effect.instant ? ` → ${tier.level}` : "";
    const combination = previous && !effect.instant ? (stacks
      ? ` · ${previous} + ${levels} = ${requested}` : ` · max(${previous}, ${levels}) = ${requested}`) : "";
    outcomes.push({ effect, level: tier.level, calculation: calculation + combination + cap });
    if (!effect.instant) effects.set(effect.id, tier.level);
    if (tier.extraDamageFraction !== undefined) {
      const extra = Math.floor(damage * tier.extraDamageFraction);
      extraDamage += extra;
      outcomes[outcomes.length - 1].calculation += ` · ${multiplyStep(damage, tier.extraDamageFraction)} = ${extra} доп. урона`;
    }
    for (const additional of tier.additionalEffects) {
      const linked = config.effects.find(({ id }) => id === additional.id);
      // A linked result may update levels, but cannot recurse through other linked results.
      const requestedLevel = Math.max(0, effects.get(additional.id) ?? 0) + additional.level;
      const linkedLevel = linked?.levels.filter(({ level }) => level > 0 && level <= requestedLevel).at(-1);
      if (linked && linkedLevel) {
        if (!linked.instant) effects.set(additional.id, linkedLevel.level);
        outcomes.push({ effect: linked, level: linkedLevel.level, calculation: `${effect.name} · +${additional.level}` });
      }
    }
  }

  function evaluateEffect(type: DamageType, damage: number) {
    const link = type.effect;
    const effect = link && config.effects.find(({ id }) => id === link.id);
    if (!link || !effect) return;
    const { level, calculation } = effectLevel(link.trigger, damage, target, options);
    const notes = [`${type.name} · ${calculation}`];
    let triggered = level > 0;
    const check = link.trigger.kind === "attribute_roll" ? link.trigger.check : link.applicationCheck;
    const accumulate = link.accumulationCheck && effects.has(effect.id) ? link.accumulationCheck : undefined;
    for (const [rule, checkLevel] of [[check, level], [accumulate, effects.get(effect.id) ?? level]] as const) {
      if (!rule || !triggered) continue;
      const result = passes(rule, checkLevel);
      notes.push(result.note);
      triggered = result.success;
    }
    if (!triggered) {
      outcomes.push({ effect, level: 0, calculation: notes.join(" · ") });
      return;
    }
    let finalLevel = level;
    for (const modifier of link.modifiers) {
      if (matches(modifier, target, options)) {
        const adjusted = Math.floor(finalLevel * modifier.multiplier);
        notes.push(`${multiplyStep(finalLevel, modifier.multiplier)} = ${adjusted}`);
        finalLevel = adjusted;
      }
    }
    applyEffect(effect, finalLevel, link.stacks, notes.join(" · "));
  }

  const traumaTotals = new Map<string, number>();
  for (const { resultType, damage, type } of components) {
    if (damage <= 0 || type.maximumHealth) continue;
    const trigger = resultType.effect?.trigger;
    if (trigger?.kind === "per_damage" && trigger.actionTotal) {
      actionTotals.set(resultType.id, (actionTotals.get(resultType.id) ?? 0) + damage);
    } else {
      evaluateEffect(resultType, damage);
    }
    for (const id of resultType.traumaEffects) traumaTotals.set(id, (traumaTotals.get(id) ?? 0) + damage);
  }
  for (const type of config.types) {
    const total = actionTotals.get(type.id);
    if (total !== undefined) evaluateEffect(type, total);
  }

  for (const effect of config.effects) {
    const trauma = effect.trauma;
    const total = traumaTotals.get(effect.id);
    if (!trauma || total === undefined) continue;
    const minimum = trauma.percent === undefined ? Infinity : target.maxHealth * trauma.percent / 100;
    const painPoint = trauma.painPoint && options.painPoint;
    if (!painPoint && (target.maxHealth <= 0 || !(trauma.inclusive ? total >= minimum : total > minimum))) continue;
    const roll = Object.hasOwn(options.rolls, trauma.attribute) ? options.rolls[trauma.attribute] : undefined;
    const label = damageAttributeLabel(trauma.attribute);
    const calculation = painPoint ? "Попадание в болевую точку" : `${total} ${trauma.inclusive ? "≥" : ">"} ${minimum} (${trauma.percent}% от ${target.maxHealth} ХП)`;
    if (roll === undefined) {
      pendingRolls.add(trauma.attribute);
      outcomes.push({ effect, level: 0, calculation: `${calculation} · ${label}: требуется бросок` });
      continue;
    }
    const tier = effect.levels.find(({ rollRange }) => rollRange
      && roll >= (rollRange.min ?? -Infinity) && roll <= (rollRange.max ?? Infinity));
    if (tier) {
      const min = tier.rollRange?.min;
      const max = tier.rollRange?.max;
      const range = `${min === undefined ? "" : `${min} ≤ `}${roll}${max === undefined ? "" : ` ≤ ${max}`}`;
      applyEffect(effect, tier.level, false, `${calculation} · ${label}: ${range}`, total);
    }
  }

  return {
    components, total: baseDamage + extraDamage, extraDamage, maxHealthLoss, outcomes,
    effects: [...effects].map(([id, level]) => ({ id, level })),
    pendingRolls: [...pendingRolls],
  };
}
