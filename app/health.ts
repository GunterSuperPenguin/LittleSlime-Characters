import { Add, CALCULATION_PRECISION, Divide, Multiply, type RoundingMode } from "./math";

export function healthStatus(current: number, maximum: number, mode: RoundingMode): string | null {
  if (current >= 0) return null;

  const deficit = Math.abs(current);
  if (deficit > maximum) return "You have died.";

  const fraction = Divide(deficit, maximum, mode, CALCULATION_PRECISION);
  const penalty = Multiply(fraction, 20, mode, CALCULATION_PRECISION);
  const target = Math.max(15, Add(10, penalty, mode));
  return `Roll ${target} or higher to get back up.`;
}
