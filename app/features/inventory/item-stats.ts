import { inventoryCategoryId } from "./inventory-config";
import { add, calculationPrecision, multiply, subtract, type RoundingMode } from "../../utils/math";
import { itemQualities, type InventoryItem } from "../../models/inventory";

const buffs = [1, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];
const debuffs = [1, 1.5, 1.25, 1, 0.75, 0.5, 0.25, 0];

export function calculateItemStats(item: InventoryItem, strength: number, mode: RoundingMode) {
  const quality = Math.max(0, itemQualities.indexOf(item.quality));
  const weapon = inventoryCategoryId(item.category) === "weapon";
  const heaviness = weapon ? item.severity : 0;
  const requiredStrength = multiply(20, heaviness, mode, calculationPrecision);
  const missingStrength = heaviness > 0
    ? Math.max(0, subtract(requiredStrength, strength, mode, calculationPrecision))
    : 0;
  const heavinessDamage = multiply(5 * quality, heaviness, mode, calculationPrecision);
  const group = item.details?.weaponGroup;
  const bladed = item.axeBlade || item.slashing > 0 || group === "blades" || group === "axes";
  const slashing = multiply(item.slashing, buffs[quality], mode, calculationPrecision);
  const piercing = multiply(item.piercing, buffs[quality], mode, calculationPrecision);
  const bludgeoning = multiply(item.bludgeoning, buffs[quality], mode, calculationPrecision);
  const baseDamage = add(add(slashing, piercing, mode, calculationPrecision), bludgeoning, mode, calculationPrecision);

  return {
    slashing: add(slashing, bladed ? heavinessDamage : 0, mode),
    piercing: add(piercing, 0, mode),
    bludgeoning: add(bludgeoning, 0, mode),
    heavinessDamage: add(heavinessDamage, 0, mode),
    damage: add(baseDamage, heavinessDamage, mode),
    critical: add(multiply(baseDamage, 2, mode, calculationPrecision), heavinessDamage, mode),
    cooldown: multiply(item.cooldown, debuffs[quality], mode),
    requiredStrength,
    penalty: multiply(missingStrength, -2, mode),
  };
}
