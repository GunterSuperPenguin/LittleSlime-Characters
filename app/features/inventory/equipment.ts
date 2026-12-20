import type { Character } from "../../models/character";
import type { InventoryItem } from "../../models/inventory";
import { inventoryCategoryId, type InventoryConfig, type InventoryTemplate } from "./inventory-config";

export const maxLimbCount = 32;
const fixedSlots = ["head", "headUnder", "torso", "torsoUnder", "torsoOver"] as const;
export type EquipmentSlot = typeof fixedSlots[number] | `belt${number}` | `limb${number}`;
export type Equipment = {
  limbCount: number;
  slots: Partial<Record<EquipmentSlot, string>>;
};

export function equipmentSlots(limbCount: number): EquipmentSlot[] {
  return [...fixedSlots, "belt1", "belt2", "belt3",
    ...Array.from({ length: limbCount }, (_, index) => `limb${index + 1}` as const)];
}

export function requiredLimbs(category: string, hands: number) {
  if (category === "weapon" || category === "shield") return Math.max(1, hands);
  return category === "catalyst" ? hands : 0;
}

function equipmentItem(item: InventoryItem, template?: InventoryTemplate) {
  const category = inventoryCategoryId(item.category);
  const details = { ...template?.item.details, ...item.details };
  const layer = template && item.templateId ? template.layering?.position ?? "main"
    : details.armorLayer || template?.layering?.position || "main";
  const hands = Number(details.hands) || 0;
  const beltLimit = item.quality === "Proto" ? 3 : item.quality === "Poor" ? 2 : 1;
  return {
    ...item, category, layer,
    armorType: String(details.armorType || details.protectionGrade || ""),
    compatibleTypes: template?.layering?.compatibleArmorTypeIds,
    beltLimit: Math.min(beltLimit, Number(details.maxQuantity) || beltLimit),
    hands: requiredLimbs(category, hands),
  };
}

type Gear = ReturnType<typeof equipmentItem>;

export function characterEquipment(character: Character, config: InventoryConfig, checkedId?: string) {
  const byTemplate = new Map(config.templates.map((entry) => [entry.id, entry]));
  // Imported characters can predate template IDs.
  const byName = new Map(config.templates.map((entry) => [entry.item.name.toLowerCase(), entry]));
  const items = character.inventory.map((item) => {
    const template = item.templateId ? byTemplate.get(item.templateId) : byName.get(item.name.toLowerCase());
    return equipmentItem(item, template?.item.category === inventoryCategoryId(item.category) ? template : undefined);
  });
  const byId = new Map(items.map((item) => [item.id, item]));
  const backpacks = items.filter((item) => item.category === "backpack" && item.equipped);
  const limbCount = character.equipment?.limbCount ?? 2;
  const allSlots = equipmentSlots(limbCount);
  const limbs = allSlots.filter((key) => key.startsWith("limb"));
  const belts = allSlots.filter((key) => key.startsWith("belt"));
  const slots: Equipment["slots"] = {};

  function at(slot: EquipmentSlot) {
    return byId.get(slots[slot] ?? "");
  }

  function beltCount(except?: EquipmentSlot) {
    const worn = belts.filter((key) => key !== except).map(at).filter((item) => item !== undefined);
    return Math.min(backpacks.length >= 2 ? 1 : 3, ...worn.map((item) => item.beltLimit));
  }

  function compatible(layer: Gear | undefined, armor: Gear | undefined) {
    if (!layer?.compatibleTypes || !armor) return true;
    return layer.compatibleTypes.includes(armor.armorType)
      || config.templates.some(({ item }) => item.category === "armor"
        && item.details?.protectionGrade === armor.armorType
        && layer.compatibleTypes?.includes(String(item.details.armorType)));
  }

  function fits(slot: EquipmentSlot, item: Gear) {
    const current = slots[slot];
    if (item.id === current) return true;
    if (Object.values(slots).includes(item.id)) return false;
    if (slot.startsWith("limb")) {
      return item.hands > 0 && item.hands <= limbs.filter((key) => !slots[key] || slots[key] === current).length;
    }
    if (slot.startsWith("belt")) {
      if (item.category !== "belt" || !backpacks.every((pack) => pack.quality === item.quality)) return false;
      const limit = Math.min(item.beltLimit, beltCount(slot));
      return belts.every((key, index) => key === slot ? index < limit
        : !slots[key] || (index < limit && at(key)?.quality === item.quality));
    }
    if (slot === "head" || slot === "headUnder") {
      return item.category === "helmet" && item.layer === (slot === "head" ? "main" : "under");
    }
    if (item.category !== "armor") return false;
    const armor = slot === "torso" ? item : at("torso");
    const inner = slot === "torsoUnder" ? item : at("torsoUnder");
    const outer = slot === "torsoOver" ? item : at("torsoOver");
    if ((armor && armor.layer !== "main") || (inner && inner.layer !== "under")) return false;
    if (!compatible(inner, armor) || !compatible(outer, armor)) return false;
    // Padding and chainmail can share the two secondary layers under medium or heavy armor.
    if (outer?.layer === "under") {
      return !!armor && !!inner && !!inner.compatibleTypes !== !!outer.compatibleTypes;
    }
    return !outer || outer.layer === "over";
  }

  function place(target: Equipment["slots"], slot: EquipmentSlot, item: Gear, preferred: EquipmentSlot[] = []) {
    target[slot] = item.id;
    if (!item.hands) return;
    let remaining = item.hands - 1;
    for (const key of [...preferred, ...limbs]) {
      if (!remaining) break;
      if (!target[key]) {
        target[key] = item.id;
        remaining--;
      }
    }
  }

  // Restore explicit positions first, then fit checked rows from older sheets or the item editor.
  const saved = character.equipment?.slots ?? {};
  for (const key of allSlots) {
    const item = byId.get(saved[key] ?? "");
    if (item?.equipped && !slots[key] && fits(key, item)) {
      place(slots, key, item, limbs.filter((limb) => saved[limb] === item.id));
    }
  }
  const unplaced: Gear[] = [];
  // Fit main armor before either lining, regardless of inventory order.
  const equipped = items.filter((item) => item.equipped);
  const primary = (item: Gear) => item.category === "armor" && item.layer === "main";
  for (const item of [...equipped.filter(primary), ...equipped.filter((item) => !primary(item))]) {
    if (Object.values(slots).includes(item.id)) continue;
    if (!item.hands && !["armor", "helmet", "belt"].includes(item.category)) continue;
    const autoPlace = !character.equipment || item.id === checkedId || Object.values(saved).includes(item.id);
    const slot = autoPlace && allSlots.find((key) => !slots[key] && fits(key, item));
    if (slot) place(slots, slot, item);
    else unplaced.push(item);
  }

  function select(slot: EquipmentSlot, id: string): Character {
    const previous = slots[slot];
    const next = byId.get(id);
    if (!allSlots.includes(slot) || (previous ?? "") === id) return character;
    if (id && (!next || !fits(slot, next))) return character;
    const updated = { ...slots };
    const removed = new Set(previous ? [previous] : []);
    const extra = at("torsoOver");
    if (!next && slot === "torso" && extra?.layer === "under") removed.add(extra.id);
    for (const key of allSlots) if (removed.has(updated[key] ?? "")) delete updated[key];
    if (next) place(updated, slot, next);
    if (!updated.torsoUnder && extra?.layer === "under") {
      updated.torsoUnder = updated.torsoOver;
      delete updated.torsoOver;
    }
    const inventory = character.inventory.map((item) => removed.has(item.id) || item.id === id
      ? { ...item, equipped: item.id === id } : item);
    return { ...character, inventory, equipment: { limbCount, slots: updated } };
  }

  function resize(count: number): Character {
    if (!Number.isInteger(count) || count < 1 || count > maxLimbCount) return character;
    const removed = new Set(limbs.slice(count).map((key) => slots[key]));
    const updated = { ...slots };
    for (const key of limbs) if (removed.has(slots[key])) delete updated[key];
    const inventory = character.inventory.map((item) => removed.has(item.id) ? { ...item, equipped: false } : item);
    return { ...character, inventory, equipment: { limbCount: count, slots: updated } };
  }

  return {
    equipment: { limbCount, slots },
    belts: belts.slice(0, belts.some((key) => slots[key]) ? beltCount() : 1),
    limbs,
    unplaced,
    options: (slot: EquipmentSlot) => items.filter((item) => fits(slot, item)),
    select,
    resize,
  };
}
