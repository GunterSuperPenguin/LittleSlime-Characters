import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { createServer } from "vite";

const dataDir = await mkdtemp(join(tmpdir(), "littleslime-equipment-"));
const previousDataDir = process.env.LITTLESLIME_DATA_DIR;
process.env.LITTLESLIME_DATA_DIR = dataDir;
after(async () => {
  if (previousDataDir === undefined) delete process.env.LITTLESLIME_DATA_DIR;
  else process.env.LITTLESLIME_DATA_DIR = previousDataDir;
  await rm(dataDir, { recursive: true, force: true });
});
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
after(() => vite.close());
const { readCharacter } = await vite.ssrLoadModule("/app/server/storage/character-input.server.ts");
const { importCharacterPortable, saveCharacter, loadCharacterPortable } =
  await vite.ssrLoadModule("/app/server/storage/character-store.server.ts");
const { maxLimbCount } = await vite.ssrLoadModule("/app/features/inventory/equipment.ts");
const { createInventoryItem, defaultInventoryConfig } = await vite.ssrLoadModule("/app/features/inventory/inventory-config.ts");
const { createInitialCreationScores } = await vite.ssrLoadModule("/app/features/progression/creation.ts");

function item(id, category, details) {
  return { ...createInventoryItem(id, defaultInventoryConfig, category), name: id, category, equipped: true, details };
}

const legacy = {
  ...createInitialCreationScores(), id: "hero", name: "Hero", level: 1, health: 20, ancestry: "", characterClass: "",
  inventory: [
    item("hat", "halmet"), item("mail", "armor"), item("belt", "belt"), item("bow", "weapon", { hands: 2 }),
    item("shield", "shield"), item("wand", "catalyst", { hands: 1 }), { ...item("sword", "weapon"), equipped: false },
  ],
};

test("legacy characters keep their equipped rows and assignments survive save and portable import", async () => {
  const character = await importCharacterPortable(legacy);
  assert.equal(character.equipment, undefined);
  assert.equal(character.inventory[0].category, "helmet");
  assert.deepEqual(character.inventory.map((row) => row.equipped), legacy.inventory.map((row) => row.equipped));
  const equipment = {
    limbCount: 4,
    slots: { head: "hat", torso: "mail", belt1: "belt", limb1: "bow", limb2: "shield", limb3: "bow", limb4: "wand" },
  };
  await saveCharacter({ ...character, equipment });
  const { document } = await loadCharacterPortable(character.id);
  assert.deepEqual(document.equipment, equipment);
  assert.deepEqual((await importCharacterPortable(document)).equipment, equipment);
  const cleared = { limbCount: 1, slots: {} };
  await saveCharacter({ ...character, inventory: [], equipment: cleared });
  assert.deepEqual((await loadCharacterPortable(character.id)).document.equipment, cleared);
});

test("rejects malformed, out-of-range and inconsistent equipment assignments", () => {
  const invalidSlots = [
    [], null, { unknown: "hat" }, { belt4: "belt" }, { limb3: "wand" }, { limb0: "wand" },
    { torso: "missing" }, { head: "mail" }, { limb1: "sword" }, { torso: "mail", torsoUnder: "mail" },
    { belt1: "belt", belt2: "belt" }, { limb1: 1 }, { limb1: "bow" }, { limb1: "wand", limb2: "wand" },
  ];
  for (const equipment of [
    null, {}, ...invalidSlots.map((slots) => ({ limbCount: 2, slots })),
    ...[0, 1.5, maxLimbCount + 1, "2"].map((limbCount) => ({ limbCount, slots: {} })),
  ]) {
    assert.throws(() => readCharacter({ ...legacy, equipment }), { name: "StorageError" }, JSON.stringify(equipment));
  }
});
