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
after(() => vite.close());
const { Inventory } = await vite.ssrLoadModule("/app/features/inventory/inventory.tsx");
const { createEmptyWallet } = await vite.ssrLoadModule("/app/models/character.ts");
const { characterEquipment, maxLimbCount } = await vite.ssrLoadModule("/app/features/inventory/equipment.ts");
const { createInventoryItem } = await vite.ssrLoadModule("/app/features/inventory/inventory-config.ts");
const { parseInventoryConfig } = await vite.ssrLoadModule("/app/features/inventory/inventory-config.server.ts");

const config = parseInventoryConfig({
  "armor.json": JSON.stringify([
    { id: "robe", name: "Robe", item_category: "armor", armor_type_id: "light-id", kd_type: "light" },
    { id: "scale", name: "Scale", item_category: "armor", armor_type_id: { $oid: "medium-id" }, kd_type: "medium" },
    { id: "plate", name: "Plate", item_category: "armor", armor_type_id: "heavy-id", kd_type: "heavy" },
    { id: "padding", name: "Padding", item_category: "armor", layering: {
      position: "under", compatible_armor_type_ids: [{ $oid: "medium-id" }, "heavy-id"],
    } },
    { id: "mail", name: "Chainmail", item_category: "armor", layering: { position: "under", compatible_with: "any_armor" } },
    { id: "coat", name: "Coat", item_category: "armor", layering: { position: "over", compatible_with: "any_armor" } },
    { id: "helm", name: "Helmet", item_category: "halmet" },
    { id: "cap", name: "Cap", item_category: "helmet", layering: { position: "under", compatible_with: "any_helmet" } },
  ]),
}, []);

function item(id, category, props = {}) {
  return { ...createInventoryItem(id, config, category), name: id, ...props };
}

const armor = config.templates.map((template) => createInventoryItem(template.id, config, template.item.category, template));
const gear = (character, checkedId) => characterEquipment(character, config, checkedId);
const options = (character, slot) => gear(character).options(slot).map(({ id }) => id);
const equipped = (character) => character.inventory.filter((row) => row.equipped).map(({ id }) => id);

test("catalog layers filter both directions and allow one main armor and helmet each", () => {
  const sheet = { inventory: [...armor, item("custom", "armor", { details: { armorLayer: "over" } })] };
  assert.deepEqual(options(sheet, "torso"), ["robe", "scale", "plate"]);
  assert.deepEqual(options(sheet, "torsoUnder"), ["padding", "mail"]);
  assert.deepEqual(options(sheet, "torsoOver"), ["coat", "custom"]);
  assert.deepEqual(options(sheet, "head"), ["helm"]);
  assert.deepEqual(options(sheet, "headUnder"), ["cap"]);
  const light = gear(sheet).select("torso", "robe");
  assert.deepEqual(options(light, "torsoUnder"), ["mail"]);
  assert.equal(gear(light).select("torsoUnder", "padding"), light);
  const padded = gear(sheet).select("torsoUnder", "padding");
  assert.deepEqual(options(padded, "torso"), ["scale", "plate"]);
  const withCap = gear(padded).select("headUnder", "cap");
  const withHelmet = gear(withCap).select("head", "helm");
  assert.deepEqual(gear(withHelmet).equipment.slots, { torsoUnder: "padding", headUnder: "cap", head: "helm" });
  assert.deepEqual(equipped(gear(withHelmet).select("headUnder", "")), ["padding", "helm"]);
});

test("padding and chainmail can share the two secondary layers under medium or heavy armor", () => {
  for (const [main, first, second] of [["scale", "padding", "mail"], ["plate", "mail", "padding"]]) {
    const body = gear({ inventory: armor }).select("torso", main);
    const under = gear(body).select("torsoUnder", first);
    assert.deepEqual(options(under, "torsoOver"), [second, "coat"]);
    const both = gear(under).select("torsoOver", second);
    assert.deepEqual(gear(both).equipment.slots, { torso: main, torsoUnder: first, torsoOver: second });
    assert.deepEqual(options(both, "torso"), ["scale", "plate"]);
    const cleared = gear(both).select("torsoUnder", "");
    assert.deepEqual(gear(cleared).equipment.slots, { torso: main, torsoUnder: second });
    assert.deepEqual(equipped(cleared), [main, second]);
  }
});

test("belt limits use quality, equipped backpacks and maxQuantity independently of pocket count", () => {
  const inventory = [
    item("first", "belt", { quality: "Proto", details: { beltSlots: 1 } }),
    item("second", "belt", { quality: "Proto" }),
    item("limited", "belt", { quality: "Proto", details: { maxQuantity: 1 } }),
    item("poor", "belt", { quality: "Poor" }),
    item("standard", "belt", { details: { beltSlots: 5 } }),
  ];
  const sheet = { inventory };
  const first = gear(sheet).select("belt1", "first");
  assert.equal(gear(first).belts.length, 3);
  assert.deepEqual(options(first, "belt2"), ["second"]);
  const poor = gear(sheet).select("belt1", "poor");
  const standard = gear(sheet).select("belt1", "standard");
  assert.equal(gear(poor).belts.length, 2);
  assert.equal(gear(standard).belts.length, 1);
  const packs = ["one", "two"].map((id) => item(id, "backpack", { quality: "Proto", equipped: true }));
  const packed = { inventory: [...inventory, ...packs] };
  assert.deepEqual(options(packed, "belt1"), ["first", "second", "limited"]);
  const belted = gear(packed).select("belt1", "first");
  assert.deepEqual(gear(belted).belts, ["belt1"]);
  assert.deepEqual(options(belted, "belt2"), []);
  assert.deepEqual(equipped(gear(belted).select("belt1", "")), ["one", "two"]);
});

test("multi-hand gear reserves free limbs and releases all of them on clearing or replacing either slot", () => {
  const sheet = { inventory: [
    item("bow", "weapon", { details: { hands: 2 } }),
    item("shield", "shield", { details: { mount: "forearm" } }),
    item("wand", "catalyst", { details: { hands: 1 } }),
    item("jewelry", "catalyst"), item("potion", "potion"),
  ] };
  assert.deepEqual(gear(sheet).limbs, ["limb1", "limb2"]);
  assert.deepEqual(options(sheet, "limb1"), ["bow", "shield", "wand"]);
  const holding = gear(sheet).select("limb2", "bow");
  assert.deepEqual(gear(holding).equipment.slots, { limb1: "bow", limb2: "bow" });
  assert.deepEqual(equipped(gear(holding).select("limb1", "")), []);
  const switched = gear(holding).select("limb2", "shield");
  assert.deepEqual(gear(switched).equipment.slots, { limb2: "shield" });
  assert.deepEqual(options(switched, "limb1"), ["wand"]);
  assert.deepEqual(equipped(switched), ["shield"]);
  assert.deepEqual(equipped(sheet), []);
});

test("resizing preserves retained slots and releases whole items using removed limbs", () => {
  const sheet = { inventory: [item("sword", "weapon"), item("staff", "catalyst", { details: { hands: 2 } })] };
  const larger = gear(sheet).resize(4);
  assert.deepEqual(gear(larger).limbs, ["limb1", "limb2", "limb3", "limb4"]);
  const sword = gear(larger).select("limb1", "sword");
  const loaded = gear(sword).select("limb4", "staff");
  const smaller = gear(loaded).resize(2);
  assert.deepEqual(smaller.equipment, { limbCount: 2, slots: { limb1: "sword" } });
  assert.deepEqual(equipped(smaller), ["sword"]);
  for (const count of [0, 1.5, maxLimbCount + 1]) assert.equal(gear(loaded).resize(count), loaded);
});

test("legacy armor combinations resolve even when both linings precede the main armor", () => {
  const inventory = ["padding", "mail", "scale"].map((id) => ({ ...armor.find((row) => row.id === id), equipped: true }));
  const restored = gear({ inventory });
  assert.deepEqual(restored.equipment.slots, { torso: "scale", torsoUnder: "padding", torsoOver: "mail" });
  assert.deepEqual(restored.unplaced, []);
});

test("legacy rows infer templates by name and preserve unrelated flags while checkboxes update assigned slots", () => {
  const legacy = { inventory: [
    item("coat-id", "armor", { name: "COAT", equipped: true }),
    item("book", "other", { equipped: true }),
    item("sword", "weapon", { equipped: true }),
    item("shield", "shield"),
  ] };
  assert.deepEqual(gear(legacy).equipment, { limbCount: 2, slots: { torsoOver: "coat-id", limb1: "sword" } });
  const changed = gear(legacy).select("torsoOver", "");
  const checked = {
    ...changed,
    inventory: changed.inventory.map((row) => ({ ...row, equipped: row.id === "shield" || row.id === "book" })),
  };
  assert.deepEqual(gear(checked, "shield").equipment.slots, { limb1: "shield" });
  assert.deepEqual(equipped(changed), ["book", "sword"]);
});

test("saved assignments win over extra checked rows and deleted items leave no stale references", () => {
  const sheet = {
    inventory: [item("extra", "weapon", { equipped: true }), item("saved", "weapon", { equipped: true })],
    equipment: { limbCount: 2, slots: { limb1: "deleted", limb2: "saved" } },
  };
  const restored = gear(sheet);
  assert.deepEqual(restored.equipment.slots, { limb2: "saved" });
  assert.deepEqual(restored.unplaced.map(({ id }) => id), ["extra"]);
  const cleared = restored.select("limb2", "");
  assert.deepEqual(equipped(cleared), ["extra"]);
  assert.deepEqual(cleared.equipment.slots, {});
});

test("template layers survive renaming and a missing catalog", () => {
  const inventory = armor.map((item) => ({ ...item, name: item.id }));
  const withoutCatalog = characterEquipment({ inventory }, { ...config, templates: [] });
  assert.deepEqual(withoutCatalog.options("headUnder").map(({ id }) => id), ["cap"]);
  assert.deepEqual(withoutCatalog.options("torsoOver").map(({ id }) => id), ["coat"]);
  assert.deepEqual(withoutCatalog.options("torsoUnder").map(({ id }) => id), ["padding", "mail"]);
});

test("the doll comes first, every select starts with Пусто, and only edit mode shows limb controls", () => {
  function render(character, editing) {
    return renderToStaticMarkup(createElement(MantineProvider, null, createElement(Inventory, {
      character: { ...character, wallet: createEmptyWallet() }, config, editing,
      carryCapacity: 100, strength: 10, roundingMode: 0, onChange() {},
    })));
  }

  const sheet = { inventory: [item("belt", "belt", { quality: "Proto" }), item("sword", "weapon")] };
  const initial = render(sheet, false);
  assert.match(initial, /Экипировка.*Переносимый вес.*Добавить предмет.*Предметы в инвентаре/s);
  const itemCells = [...initial.matchAll(/<th [^>]*scope="row"[^>]*>(.*?)<\/th>/gs)];
  assert.equal(itemCells.length, sheet.inventory.length);
  for (const [, cell] of itemCells) {
    assert.match(cell, /aria-label="Изменить"[^>]*title="Изменить".*lucide-pencil.*Дублировать предмет.*Удалить предмет/s);
  }
  assert.doesNotMatch(initial, />Изменить<|inventory-cell-action/);
  assert.doesNotMatch(initial, /Добавить конечность|Убрать конечность/);
  const expanded = render(gear(gear(sheet).resize(4)).select("belt1", "belt"), true);
  assert.match(expanded, /Убрать конечность.*Добавить конечность/s);
  for (const [html, count] of [[initial, 8], [expanded, 12]]) {
    const selects = [...html.matchAll(/<select [^>]+>(.*?)<\/select>/gs)];
    assert.equal(selects.length, count);
    for (const [, options] of selects) assert.match(options, /^<option value=""[^>]*>Пусто<\/option>/);
  }
});
