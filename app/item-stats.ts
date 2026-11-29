import { Add, CALCULATION_PRECISION, Multiply, Subtract, type RoundingMode } from "./math";
import { ITEM_QUALITIES, type InventoryItem } from "./model";

const buffs = [1, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const debuffs = [1, 1.5, 1.25, 1, 0.75, 0.5, 0.25, 0];

export function calculateItemStats(item: InventoryItem, strength: number, mode: RoundingMode) {
  const quality = Math.max(0, ITEM_QUALITIES.indexOf(item.quality));
  const weapon = item.category === "Weapon";
  const requiredStrength = weapon ? Multiply(20, item.weight, mode, CALCULATION_PRECISION) : 0;
  const missingStrength = Math.max(0, Subtract(requiredStrength, strength, 2));
  const weightDamage = weapon ? Multiply(Multiply(5, quality), item.weight, mode, CALCULATION_PRECISION) : 0;
  const slashing = Multiply(item.slashing, buffs[quality], mode, CALCULATION_PRECISION);
  const piercing = Multiply(item.piercing, buffs[quality], mode, CALCULATION_PRECISION);
  const bludgeoning = Multiply(item.bludgeoning, buffs[quality], mode, CALCULATION_PRECISION);
  const baseDamage = Add(Add(slashing, piercing, mode, CALCULATION_PRECISION), bludgeoning, mode, CALCULATION_PRECISION);

  return {
    slashing: Add(slashing, weapon && item.axeBlade ? weightDamage : 0, mode),
    piercing: Add(piercing, 0, mode),
    bludgeoning: Add(bludgeoning, 0, mode),
    weightDamage: Add(weightDamage, 0, mode),
    damage: Add(baseDamage, weightDamage, mode),
    critical: Add(Multiply(baseDamage, 2, mode, CALCULATION_PRECISION), weightDamage, mode),
    cooldown: Multiply(item.cooldown, debuffs[quality], mode),
    requiredStrength,
    penalty: Multiply(missingStrength, -2, mode),
  };
}
