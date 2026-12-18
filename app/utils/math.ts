export type RoundingMode = 0 | 1 | 2;

export const defaultRoundingMode: RoundingMode = 0;
// Retain the full precision of JavaScript numbers for intermediate calculations.
export const calculationPrecision = 324;

function shiftDecimal(value: number, places: number): number {
  const [digits, exponent] = value.toExponential().split("e");
  return Number(`${digits}e${Number(exponent) + places}`);
}

function roundResult(value: number, mode: RoundingMode, decimals: number): number {
  if (!Number.isInteger(decimals) || decimals < 0) {
    throw new RangeError("Decimal places must be a nonnegative integer.");
  }
  if (!Number.isFinite(value) || decimals >= calculationPrecision) return value;

  const scaled = decimals === 0 ? value : shiftDecimal(value, decimals);
  const magnitude = Math.abs(scaled);
  if (magnitude >= Number.MAX_SAFE_INTEGER) return value;

  // Absorb floating-point noise at decimal boundaries such as 0.1 + 0.2.
  const tolerance = Math.min(magnitude * Number.EPSILON, 1e-7);
  let rounded: number;
  if (mode === 1) {
    rounded = Math.floor(scaled + tolerance);
  } else if (mode === 2) {
    rounded = Math.ceil(scaled - tolerance);
  } else {
    const whole = Math.floor(magnitude);
    const nearest = magnitude - whole >= 0.5 - tolerance ? whole + 1 : whole;
    rounded = Math.sign(scaled) * nearest;
  }

  if (rounded === 0) return 0;
  return decimals === 0 ? rounded : shiftDecimal(rounded, -decimals);
}

export function add(a: number, b: number, mode: RoundingMode = defaultRoundingMode, decimals = 0): number {
  return roundResult(a + b, mode, decimals);
}

export function subtract(a: number, b: number, mode: RoundingMode = defaultRoundingMode, decimals = 0): number {
  return roundResult(a - b, mode, decimals);
}

export function divide(a: number, b: number, mode: RoundingMode = defaultRoundingMode, decimals = 0): number {
  return roundResult(a / b, mode, decimals);
}

export function multiply(a: number, b: number, mode: RoundingMode = defaultRoundingMode, decimals = 0): number {
  return roundResult(a * b, mode, decimals);
}

export function sqrt(a: number, mode: RoundingMode = defaultRoundingMode, decimals = 0): number {
  return roundResult(Math.sqrt(a), mode, decimals);
}
