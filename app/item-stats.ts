import { inventoryCategoryId } from "./inventory-config";
import { Add, CALCULATION_PRECISION, Multiply, Subtract, type RoundingMode } from "./math";
import { ITEM_QUALITIES, type InventoryItem } from "./model";

const buffs = [1, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const debuffs = [1, 1.5, 1.25, 1, 0.75, 0.5, 0.25, 0];

export function calculateItemStats(item: InventoryItem, strength: number, mode: RoundingMode) {
  const quality = Math.max(0, ITEM_QUALITIES.indexOf(item.quality));
  const weapon = inventoryCategoryId(item.category) === "weapon";
  const heaviness = weapon ? item.severity : 0;
  const requiredStrength = Multiply(20, heaviness, mode, CALCULATION_PRECISION);
  const missingStrength = heaviness > 0
    ? Math.max(0, Subtract(requiredStrength, strength, mode, CALCULATION_PRECISION))
    : 0;
  const heavinessDamage = Multiply(5 * quality, heaviness, mode, CALCULATION_PRECISION);
  const group = item.details?.weaponGroup;
  const bladed = item.axeBlade || item.slashing > 0 || group === "blades" || group === "axes";
  const slashing = Multiply(item.slashing, buffs[quality], mode, CALCULATION_PRECISION);
  const piercing = Multiply(item.piercing, buffs[quality], mode, CALCULATION_PRECISION);
  const bludgeoning = Multiply(item.bludgeoning, buffs[quality], mode, CALCULATION_PRECISION);
  const baseDamage = Add(Add(slashing, piercing, mode, CALCULATION_PRECISION), bludgeoning, mode, CALCULATION_PRECISION);

  return {
    slashing: Add(slashing, bladed ? heavinessDamage : 0, mode),
    piercing: Add(piercing, 0, mode),
    bludgeoning: Add(bludgeoning, 0, mode),
    heavinessDamage: Add(heavinessDamage, 0, mode),
    damage: Add(baseDamage, heavinessDamage, mode),
    critical: Add(Multiply(baseDamage, 2, mode, CALCULATION_PRECISION), heavinessDamage, mode),
    cooldown: Multiply(item.cooldown, debuffs[quality], mode),
    requiredStrength,
    penalty: Multiply(missingStrength, -2, mode),
  };
}
