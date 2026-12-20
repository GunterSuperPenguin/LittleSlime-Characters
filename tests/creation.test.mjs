import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { MantineProvider } from "@mantine/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const dataDir = await mkdtemp(join(tmpdir(), "littleslime-creation-"));
const previousDataDir = process.env.LITTLESLIME_DATA_DIR;
process.env.LITTLESLIME_DATA_DIR = dataDir;
after(async () => {
  if (previousDataDir === undefined) delete process.env.LITTLESLIME_DATA_DIR;
  else process.env.LITTLESLIME_DATA_DIR = previousDataDir;
  await rm(dataDir, { recursive: true, force: true });
});

const configDir = join(dataDir, "configs", "test");
await mkdir(configDir, { recursive: true });
await writeFile(join(configDir, "levels.json"), JSON.stringify([
  { level: 1, stat_points: 66 }, { level: 2, stat_points: 1 }, { level: 3 }, { level: 4, stat_points: 2 },
]));

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
after(() => vite.close());
const { loadConfig } = await vite.ssrLoadModule("/app/server/storage/config-store.server.ts");
const { createCharacterFromDraft, loadCharacter, saveCharacter } =
  await vite.ssrLoadModule("/app/server/storage/character-store.server.ts");
const { createInitialCreationScores, getCreationAllocation, validateCreation } = await vite.ssrLoadModule("/app/features/progression/creation.ts");
const { CreationStats } = await vite.ssrLoadModule("/app/features/progression/creation-stats.tsx");
const { calculateCharacterRules } = await vite.ssrLoadModule("/app/features/character/character-rules.ts");
const config = await loadConfig("test");

function draft(level, attributes = {}, skills = {}) {
  const initial = createInitialCreationScores();
  return {
    level, name: "Hero", inventory: [], traitIds: [], ancestry: "", characterClass: "",
    attributes: { ...initial.attributes, ...attributes }, skills: { ...initial.skills, ...skills },
  };
}

const { validateLevelUpChoices, getLevelUpSkillGroups } = await vite.ssrLoadModule("/app/features/progression/level-up.ts");
const { setBaseAttribute } = await vite.ssrLoadModule("/app/models/character.ts");

test("the 30 cap applies to every level and to subsequent saves", async () => {
  for (const level of [1, 2, 3]) {
    const hero = draft(level, { dexterity: 30 }, { acrobatics: 30 });
    assert.equal(validateCreation(hero, config), null);
    const created = await createCharacterFromDraft("test", hero);
    for (const invalid of [
      draft(level, { strength: 31 }), draft(level, { dexterity: 30 }, { acrobatics: 31 }),
      draft(level, { strength: 3 }), draft(level, {}, { acrobatics: 2 }),
      draft(level, { strength: 4.5 }), draft(level, {}, { acrobatics: 3.5 }),
    ]) {
      assert.ok(validateCreation(invalid, config));
      await assert.rejects(createCharacterFromDraft("test", invalid), { name: "StorageError" });
      assert.throws(() => saveCharacter({ ...created, ...invalid }), { name: "StorageError" });
    }
  }
  assert.ok(validateCreation(draft(5), config));
});

test("only spending above the starting pool uses earned points and level two retains free allocation", async () => {
  const full = { strength: 30, dexterity: 21 }; // 67 including four other attributes at 4.
  const allocation = getCreationAllocation(draft(3, full), config.levels, 0);
  assert.deepEqual([allocation.starting, allocation.earned, allocation.spent, allocation.budget], [66, 1, 67, 67]);
  for (const [level, dexterity, valid] of [
    [1, 20, true], [1, 21, false], [2, 30, true], [3, 21, true], [3, 22, false], [4, 23, true], [4, 24, false],
  ]) {
    const hero = draft(level, { ...full, dexterity });
    assert.equal(validateCreation(hero, config) === null, valid);
    if (valid) await createCharacterFromDraft("test", hero);
    else await assert.rejects(createCharacterFromDraft("test", hero), { name: "StorageError" });
  }
});

test("skill budgets use rounded gains and cannot borrow from another group", async () => {
  const hero = draft(3, { dexterity: 11, intelligence: 15 }, { acrobatics: 14 });
  const group = (mode) => getCreationAllocation(hero, config.levels, mode).groups.find(({ attribute }) => attribute === "dexterity");
  assert.equal(group(0).budget, 20);
  assert.equal(group(1).budget, 19);
  assert.equal(validateCreation(hero, config, 0), null);
  assert.ok(validateCreation(hero, config, 1));
  assert.equal(validateCreation({ ...hero, level: 2 }, config, 1), null);
  const over = { ...hero, skills: { ...hero.skills, acrobatics: 15 } };
  await assert.rejects(createCharacterFromDraft("test", over), /Ловкость/);
  const previous = draft(1, { dexterity: 10 });
  const gain = getLevelUpSkillGroups(previous, hero, 0).find(({ attribute }) => attribute === "dexterity");
  assert.equal(gain.earned, 2);
});

test("Athletics follows Strength through creation, edits and advancement even when submitted separately", async () => {
  const hero = draft(1, { strength: 17 }, { athletics: 29 });
  const created = await createCharacterFromDraft("test", hero);
  assert.equal(created.skills.athletics, 17);
  const changed = { ...created, ...setBaseAttribute(created, "strength", 19) };
  assert.equal(changed.skills.athletics, 19);
  const saved = await saveCharacter({ ...changed, skills: { ...changed.skills, athletics: 4 } });
  assert.equal(saved.skills.athletics, 19);
  const next = { ...saved, level: 2, attributes: { ...saved.attributes, strength: 20 }, skills: { ...saved.skills, athletics: 30 } };
  assert.ok(!getLevelUpSkillGroups(saved, next, 0).some(({ attribute }) => attribute === "strength"));
  await saveCharacter(saved, next);
  assert.equal((await loadCharacter(saved.id)).skills.athletics, 20);
});

test("level-up rewards and the global cap are both enforced", () => {
  const base = draft(2, { strength: 30, dexterity: 20 }, { acrobatics: 30 });
  const next = { ...base, level: 3 };
  const check = (changes) => validateLevelUpChoices(base, { ...next, ...changes }, { level: 3, statPoints: 1, traitChoices: [] }, [], 0);
  assert.equal(check({ attributes: { ...base.attributes, dexterity: 21 } }), null);
  assert.ok(check({ attributes: { ...base.attributes, dexterity: 22 } }));
  assert.ok(check({ attributes: { ...base.attributes, strength: 31 } }));
  assert.ok(check({ attributes: { ...base.attributes, dexterity: 21 }, skills: { ...base.skills, acrobatics: 31 } }));
});

test("older over-cap sheets remain loadable without rewriting the original on read", async () => {
  const hero = await createCharacterFromDraft("test", draft(2));
  const path = join(dataDir, "characters", hero.id, "main.json");
  const original = JSON.stringify({ ...hero, ...draft(2, { strength: 42 }, { athletics: 64, magic: 48 }) });
  await writeFile(path, original);
  const loaded = await loadCharacter(hero.id);
  assert.deepEqual([loaded.attributes.strength, loaded.skills.athletics, loaded.skills.magic], [30, 30, 30]);
  assert.equal(await readFile(path, "utf8"), original);
});

test("earned points and remaining group budgets are displayed without an Athletics input", () => {
  function render(character) {
    const { scores } = calculateCharacterRules(character, undefined, undefined, [], 0);
    return renderToStaticMarkup(createElement(MantineProvider, null, createElement(CreationStats, {
      character, scores, catalog: config.traits, levels: config.levels, roundingMode: 0, onChange() {},
    })));
  }
  assert.match(render(draft(1)), /Осталось: 42 из 66/);
  assert.doesNotMatch(render(draft(2)), /Осталось:|За уровни:/);
  const higher = render(draft(3, { strength: 30, dexterity: 21 }));
  assert.match(higher, /Осталось: 0 из 67/);
  assert.match(higher, /За уровни: 1 \/ 1/);
  assert.match(higher, /Атлетика: <strong>30<\/strong>/);
  assert.doesNotMatch(higher, /<label[^>]*>Атлетика/);
  assert.match(render(draft(3, { strength: 30, dexterity: 22 })), /Превышение: 1/);
});

test("Athletics uses modified Strength and its own bonuses before derived rules, with separate rolls", () => {
  const race = { name: "Test", statModifiers: { strength: { value: 2, roll: 4 }, athletics: { value: 1, roll: 1 } } };
  const buff = { slug: "score", target: "stat_value", operations: ["add"], allowedStats: [] };
  const inventory = { ...config.inventory, buffs: [buff] };
  const gear = { equipped: true, category: "gear", name: "Gauntlets", buffs: [
    { tag: "score", stat: "power", operation: "add", value: 3 },
    { tag: "score", stat: "acrobatics", operation: "add", value: 5 },
  ] };
  const bonuses = [{
    key: "athletic", stat: "athletics", tags: [{ stat: "athletics", operator: "gte", value: 15 }],
    effects: [{ operation: "add", target: "charisma", value: 1 }],
  }];
  const effects = [{ id: "cold", name: "Cold", levels: [{ level: 1, statModifiers: { power: { value: -2 }, all_rolls: { roll: -1 } } }] }];
  const rules = (strength, statuses = []) => calculateCharacterRules({
    ...draft(2, { strength }, { athletics: 1, acrobatics: 29 }), inventory: [gear], statusEffects: statuses,
  }, race, undefined, bonuses, 0, inventory, effects);
  const normal = rules(10);
  assert.equal(normal.scores.strength.value, 15);
  assert.equal(normal.scores.athletics.base, 10);
  assert.equal(normal.scores.athletics.value, 16);
  assert.equal(normal.scores.athletics.rollBonus, 1);
  assert.equal(normal.scores.charisma.value, 5);
  assert.equal(normal.scores.acrobatics.value, 30);
  const cold = rules(10, [{ id: "cold", level: 1 }]);
  assert.equal(cold.scores.athletics.value, 14);
  assert.equal(cold.scores.athletics.rollBonus, 0);
  assert.equal(cold.scores.charisma.value, 4);
  const capped = rules(30);
  assert.equal(capped.scores.athletics.value, 30);
  assert.equal(capped.scores.strength.value, 30);
  assert.equal(capped.carryCapacity, 1200);
});
