import { add, calculationPrecision, divide, multiply, type RoundingMode } from "../../utils/math";

export function healthStatus(current: number, maximum: number, mode: RoundingMode): string | null {
  if (current >= 0) return null;

  const deficit = Math.abs(current);
  if (deficit > maximum) return "Персонаж погиб.";

  const fraction = divide(deficit, maximum, mode, calculationPrecision);
  const penalty = multiply(fraction, 20, mode, calculationPrecision);
  const target = Math.max(15, add(10, penalty, mode));
  return `Чтобы встать, выбросьте ${target} или больше.`;
}
