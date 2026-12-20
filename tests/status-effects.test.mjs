import assert from "node:assert/strict";
import { after, test } from "node:test";
import { MantineProvider } from "@mantine/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
const { parseConfig } = await vite.ssrLoadModule("/app/config/config.server.ts");
const { calculateCharacterRules } = await vite.ssrLoadModule("/app/features/character/character-rules.ts");
const { calculateDamage } = await vite.ssrLoadModule("/app/features/damage/calculate-damage.ts");
const { StatusEffectBadges } = await vite.ssrLoadModule("/app/features/damage/damage.tsx");
const { createInitialCreationScores } = await vite.ssrLoadModule("/app/features/progression/creation.ts");
after(() => vite.close());

const { damage, races, inventory } = parseConfig("test", {
  "Race.json": JSON.stringify([{ name: "Test", base_stick_length: 8, stat_modifiers: { power: { value: 1 } } }]),
  "TypesDamage.json": JSON.stringify([{
    id: "cold", name: "Cold", armor_multiplier: 1,
    status_effect: { effect_id: "chill", trigger: { kind: "per_damage", damage: 10, levels: 1 } },
  }]),
  "Effects.json": JSON.stringify([
    { id: "chill", name: "Chill", levels: [
      { level: 1, stat_modifiers: { kd: { value: -2 }, dexterity: { roll: -1 } } },
      { level: 2, stat_modifiers: { kd: { value: -3 }, dexterity: { roll: -2 } } },
    ] },
    { id: "hunger", name: "Hunger", levels: [
      { level: -1, stat_modifiers: { all_rolls: { roll: 1 } } },
      { level: 1, rich_description: "Hungry" },
      { level: 2, movement_multiplier: 0.5, stat_modifiers: {
        power: { value: -2 }, body_type: { value: -1 }, all_rolls: { roll: -2 }, perception: { value: -1, roll: -1 },
      } },
    ] },
    { id: "fear", name: "Fear", levels: [
      { level: 1, disadvantage_rolls: ["combat"], stat_modifiers: { combat_rolls: { roll: -1 }, block: { value: -2 } } },
    ] },
  ]),
});

const base = { ...createInitialCreationScores(), level: 1, characterClass: "", inventory: [] };
function rules(statusEffects) {
  return calculateCharacterRules({ ...base, statusEffects }, races[0], undefined, [], 0, inventory, damage.effects);
}

function toolbar({ activeEffects }) {
  return renderToStaticMarkup(createElement(MantineProvider, null, createElement(StatusEffectBadges, { effects: activeEffects })));
}

test("active tiers stack with existing scores before derived stats and combat rolls", () => {
  const before = rules([]);
  const active = rules([{ id: "chill", level: 1 }, { id: "hunger", level: 2 }, { id: "fear", level: 1 }]);
  assert.equal(active.scores.strength.value, before.scores.strength.value - 2);
  assert.equal(active.scores.strength.base, base.attributes.strength);
  assert.equal(active.scores.dexterity.rollBonus, -3);
  assert.equal(active.scores.perception.value, base.skills.perception - 1);
  assert.equal(active.scores.perception.rollBonus, -3);
  assert.equal(active.scores.perception.sources[0].kind, "effect");
  assert.equal(active.kd, before.kd - 3);
  assert.equal(active.maxHealth, before.maxHealth - 10);
  assert.equal(active.turnLength, 4);
  const combat = new Map(active.combatBuffs.map(({ key, value }) => [key, value]));
  assert.equal(combat.get("attack_roll"), -3);
  assert.equal(combat.get("block_roll"), -5);
  assert.equal(combat.get("attack_roll:disadvantage"), "disadvantage");
  assert.deepEqual(rules([]), before);
});

test("toolbar and rolls follow negative levels, descriptive tiers and removal", () => {
  const fed = rules([{ id: "hunger", level: -1 }]);
  assert.match(toolbar(fed), /Hunger · Уровень -1/);
  assert.equal(fed.scores.insight.rollBonus, 1);
  const hungry = rules([{ id: "hunger", level: 1 }]);
  assert.match(toolbar(hungry), /Hunger · Уровень 1/);
  assert.equal(hungry.scores.insight.rollBonus, 0);
  assert.doesNotMatch(toolbar(rules([])), /role="listitem"/);
  assert.deepEqual(rules([{ id: "missing", level: 1 }, { id: "chill", level: 99 }]), rules([]));
});

test("damage preview leaves active effects intact and applying replaces the previous tier", () => {
  const effects = [{ id: "chill", level: 1 }];
  const before = rules(effects);
  const result = calculateDamage(damage, [{ typeId: "cold", amount: before.kd + 10 }], {
    effects, bodyAc: before.kd, maxHealth: before.maxHealth,
  }, { headshot: false, conditions: new Set(), rolls: {} });
  assert.equal(result.total, 10);
  assert.match(toolbar(rules(effects)), /Chill · Уровень 1/);
  const applied = rules(result.effects);
  assert.equal(applied.kd, before.kd - 1);
  assert.equal(applied.scores.dexterity.rollBonus, -2);
  assert.match(toolbar(applied), /Chill · Уровень 2/);
  assert.doesNotMatch(toolbar(applied), /Chill · Уровень 1/);
});
