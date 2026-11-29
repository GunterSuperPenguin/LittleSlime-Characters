import { Add, CALCULATION_PRECISION, Divide, Multiply, type RoundingMode } from "./math";

export function healthStatus(current: number, maximum: number, mode: RoundingMode): string | null {
  if (current >= 0) return null;

  const deficit = Math.abs(current);
  if (deficit > maximum) return "Персонаж погиб.";

  const fraction = Divide(deficit, maximum, mode, CALCULATION_PRECISION);
  const penalty = Multiply(fraction, 20, mode, CALCULATION_PRECISION);
  const target = Math.max(15, Add(10, penalty, mode));
  return `Чтобы встать, выбросьте ${target} или больше.`;
}
