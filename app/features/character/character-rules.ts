import { applyBonusFlag, applyBonusNumber, evaluateBonusRules, type BonusRule } from "./bonus-rules";
import {
  calculateCharacterScores,
  calculateMaxHealth,
  finalizeScores,
  getClassDevelopmentTiers,
  normalizeConfigIdentity,
  type CharacterScores,
  type ConfigIdentity,
  type ScoreKey,
  type ScoreModifiers,
} from "../../config/config";
import type { DamageEffect, StatusEffect } from "../damage/damage-config";
import { defaultInventoryConfig, inventoryCategoryId, type InventoryConfig } from "../inventory/inventory-config";
import { applyItemBuffNumber, describeCombatBuffs, equippedItemBuffs, type BuffModifier } from "../inventory/item-buff-rules";
import { add, calculationPrecision, defaultRoundingMode, multiply, type RoundingMode } from "../../utils/math";
import { attributeDefinitions, skillGroups, calculateRollModifier, type Character } from "../../models/character";

export const combatRolls = [
  { target: "attack_roll", label: "Ролл атаки" },
  { target: "block_roll", label: "Ролл блока" },
  { target: "dodge_roll", label: "Ролл уворота" },
  { target: "counteraction_roll", label: "Ролл контрдействия" },
  { target: "fist_attack_roll", label: "Ролл атаки кулаками" },
  { target: "ranged_attack_roll", label: "Ролл дальнобойным" },
];

const scoreFields = [...attributeDefinitions, ...skillGroups.flatMap(({ skills }) => [...skills])];
const scoreKeys = new Map<string, ScoreKey>([["power", "strength"], ["body_type", "constitution"]]);
const scoreLabels = new Map(scoreFields.map(({ key, label }) => [key, label]));
for (const { key } of scoreFields) {
  scoreKeys.set(key, key);
  scoreKeys.set(key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), key);
}

function applyStatusEffects(
  scores: CharacterScores,
  statuses: readonly StatusEffect[],
  definitions: readonly DamageEffect[],
) {
  const activeEffects = [];
  const combatBuffs: BuffModifier[] = [];
  let kd = 0;
  let movementMultiplier = 1;
  for (const { id, level } of statuses) {
    const effect = definitions.find((entry) => entry.id === id);
    const tier = effect?.levels.find((entry) => entry.level === level);
    if (!effect || !tier) continue;
    activeEffects.push({ id, name: effect.name, level, description: tier.description });
    const modifiers = tier.statModifiers;
    kd += modifiers.kd?.value ?? 0;
    movementMultiplier *= tier.movementMultiplier;

    const allRolls = modifiers.all_rolls?.roll ?? 0;
    const specific: ScoreModifiers = {};
    for (const [stat, modifier] of Object.entries(modifiers)) {
      const key = scoreKeys.get(stat);
      if (key) specific[key] = modifier;
    }
    for (const { key } of scoreFields) {
      const modifier = specific[key];
      const value = modifier?.value ?? 0;
      const roll = (modifier?.roll ?? 0) + allRolls;
      if (!value && !roll) continue;
      const score = scores[key];
      score.value += value;
      score.rollBonus += roll;
      score.sources.push({ kind: "effect", name: `${effect.name} · Уровень ${level}`, value, roll });
    }

    const combat = allRolls + (modifiers.combat_rolls?.roll ?? 0);
    for (const { target, label } of combatRolls) {
      // Effects use "attack", "block", etc. for the sheet's corresponding roll.
      const modifier = modifiers[target.replace(/_roll$/, "")];
      const value = combat + (modifier?.value ?? 0) + (modifier?.roll ?? 0);
      if (value) combatBuffs.push({ target, label, operation: "add", value });
      if (tier.combatDisadvantage) combatBuffs.push({ target, label, operation: "disadvantage" });
    }
  }
  return { activeEffects, kd, movementMultiplier, combatBuffs };
}

function formulaVariables(scores: CharacterScores, level: number, healthMultiplier: number, roundingMode: RoundingMode) {
  const perception = scores.perception;
  return {
    ...Object.fromEntries([...scoreKeys].map(([field, key]) => [field, scores[key].value])),
    level,
    health_multiplier: healthMultiplier,
    perception_modifier: calculateRollModifier(perception.value, roundingMode, perception.rollBonus, perception.rollOverride),
  };
}

export function calculateCharacterRules(
  character: Character,
  race: ConfigIdentity | undefined,
  characterClass: ConfigIdentity | undefined,
  bonuses: readonly BonusRule[],
  roundingMode: RoundingMode,
  inventoryConfig: InventoryConfig = defaultInventoryConfig,
  damageEffects: readonly DamageEffect[] = [],
) {
  const scores = calculateCharacterScores(character, race, characterClass);
  const initialStrength = scores.strength.value;
  const itemBuffs = equippedItemBuffs(character.inventory, inventoryConfig);
  for (const buff of itemBuffs) {
    if ((buff.target !== "stat_value" && buff.target !== "stat_roll") || buff.stat === undefined || buff.value === undefined) continue;
    const key = scoreKeys.get(buff.stat);
    if (!key) continue;
    const score = scores[key];
    if (buff.target === "stat_value") {
      const value = applyItemBuffNumber(score.value, [buff], buff.target);
      if (value === score.value) continue;
      score.sources.push({ kind: "item", name: buff.itemName, value: value - score.value, roll: 0 });
      score.value = value;
    } else if (buff.operation === "set") {
      score.rollOverride = buff.value;
      score.sources.push({ kind: "item", name: buff.itemName, value: 0, roll: 0, setRoll: buff.value });
    } else if (buff.operation === "add" && buff.value !== 0 && Number.isFinite(score.rollBonus + buff.value)) {
      score.rollBonus += buff.value;
      score.sources.push({ kind: "item", name: buff.itemName, value: 0, roll: buff.value });
    }
  }
  const status = applyStatusEffects(scores, character.statusEffects ?? [], damageEffects);
  finalizeScores(scores, initialStrength);
  const healthMultiplier = characterClass?.healthMultiplier ?? 1;
  const variables = formulaVariables(scores, character.level, healthMultiplier, roundingMode);
  const classIds = characterClass?.aliases ?? [character.characterClass];
  const scoreRules = evaluateBonusRules(bonuses, variables, classIds)
    .filter(({ effects }) => effects.some(({ target }) => scoreKeys.has(target)));

  const beforeBonuses = scores.strength.value;
  // Evaluate score bonuses once so rules cannot trigger each other recursively.
  for (const rule of scoreRules) {
    for (const target of new Set(rule.effects.map(({ target }) => target))) {
      const key = scoreKeys.get(target);
      if (!key) continue;
      const score = scores[key];
      const value = applyBonusNumber(score.value, [rule], target);
      if (value === score.value) continue;
      const source = scoreKeys.get(rule.stat);
      score.sources.push({ kind: "bonus", name: source ? scoreLabels.get(source) ?? rule.stat : rule.stat, value: value - score.value, roll: 0 });
      score.value = value;
    }
  }

  finalizeScores(scores, beforeBonuses);
  const applied = evaluateBonusRules(bonuses, formulaVariables(scores, character.level, healthMultiplier, roundingMode), classIds)
    .flatMap((rule) => {
      // The old Constitution rule replaced base HP with just the level bonus.
      if (rule.stat !== "body_type" || rule.key !== "maximum_health") return [rule];
      const effects = rule.effects.filter(({ target, operation }) => target !== "max_health" || operation !== "set");
      return effects.length ? [{ ...rule, effects }] : [];
    });
  const activeRules = new Map(scoreRules.map((rule) => [JSON.stringify([rule.stat, rule.key]), rule]));
  for (const rule of applied) {
    if (rule.effects.length && rule.effects.every(({ target }) => target === "passive_lie_detection")) continue;
    if (!rule.effects.length || rule.effects.some(({ target }) => !scoreKeys.has(target))) {
      activeRules.set(JSON.stringify([rule.stat, rule.key]), rule);
    }
  }
  const movement = race?.movement;
  const baseTurnLength = movement?.baseStickLength != null
    ? multiply(movement.baseStickLength, movement.stickLengthMultiplier, defaultRoundingMode, calculationPrecision)
    : null;
  const turnLength = applyItemBuffNumber(applyBonusNumber(baseTurnLength, applied, "move_sticks"), itemBuffs, "move_sticks");
  const magicalTriad = [character.characterClass, ...classIds].some((name) =>
    ["druid", "mage", "warlock", "друид", "маг", "колдун"].includes(normalizeConfigIdentity(name)),
  );
  const maxHealth = applyBonusNumber(
    calculateMaxHealth(scores.constitution.value, character.level, healthMultiplier, roundingMode), applied, "max_health",
  );
  const mentalCd = applyBonusNumber(scores.intelligence.value * (magicalTriad ? 4 : 2), applied, "mental_cooldown");
  const raceCarryCapacity = (Math.max(0, scores.strength.value) * 40 + (race?.carryWeightBonus ?? 0))
    * (race?.carryWeightMultiplier ?? 1);
  const carryCapacity = applyItemBuffNumber(raceCarryCapacity, itemBuffs, "carry_weight");
  const insight = scores.insight;
  const passiveInsight = 10 + calculateRollModifier(insight.value, roundingMode, insight.rollBonus, insight.rollOverride);
  const developmentSlots = getClassDevelopmentTiers(characterClass, character.classDevelopment)
    .reduce((total, { tier }) => total + tier.spellSlots, 0);
  const slots = applyBonusNumber((characterClass?.spellSlots ?? 0) + developmentSlots, applied, "spell_slots");
  let kd = scores.constitution.value + (race?.kdBonus ?? 0);
  let helmetKd = 0;
  for (const item of character.inventory) {
    if (!item.equipped) continue;
    const category = inventoryCategoryId(item.category);
    if (category === "armor" || category === "shield") kd += item.armorClass;
    if (category === "helmet") helmetKd += item.armorClass;
  }

  const declaredTargets = new Set([
    ...bonuses.flatMap(({ effects }) => effects.map(({ target }) => target)),
    ...itemBuffs.map(({ target }) => target),
  ]);
  const values: Record<string, number | boolean> = { passive_lie_detection: passiveInsight };
  for (const [target, base] of [
    ["physical_defense", null], ["passive_perception", null],
    ["bullet_magic", characterClass?.magicBulletModifier ?? 0], ["thrown_damage_multiplier", 1],
    ["mental_damage_multiplier", 1], ["poison_effect_multiplier", 1],
  ] as const) {
    if (!declaredTargets.has(target)) continue;
    const value = applyItemBuffNumber(applyBonusNumber(base, applied, target), itemBuffs, target);
    if (value !== null) values[target] = value;
  }
  const twoHanded = "can_wield_two_handed_weapons_one_handed";
  if (declaredTargets.has(twoHanded)) values[twoHanded] = applyBonusFlag(false, applied, twoHanded);

  return {
    scores, values, activeRules: [...activeRules.values()],
    activeEffects: status.activeEffects,
    turnLength: turnLength === null ? null : turnLength * status.movementMultiplier,
    actions: applyItemBuffNumber(applyBonusNumber(movement?.actions ?? null, applied, "actions"), itemBuffs, "actions"),
    counteraction: applyItemBuffNumber(applyBonusNumber(movement?.counteraction ?? null, applied, "counter_actions"), itemBuffs, "counter_actions"),
    maxHealth: Math.max(0, add(applyItemBuffNumber(maxHealth, itemBuffs, "max_health"), -(character.maxHealthLoss ?? 0), roundingMode)),
    carryCapacity: Math.max(0, add(carryCapacity, 0, roundingMode)),
    combatBuffs: describeCombatBuffs([...itemBuffs, ...status.combatBuffs]),
    kd: add(kd, status.kd, roundingMode),
    helmetKd: add(helmetKd, 0, roundingMode),
    mentalCd: add(applyItemBuffNumber(mentalCd, itemBuffs, "mental_kd"), 0, roundingMode),
    spellSlots: Math.max(0, add(slots, 0, roundingMode)),
  };
}
