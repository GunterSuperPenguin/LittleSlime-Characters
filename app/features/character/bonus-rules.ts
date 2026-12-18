type BinaryOperator = "+" | "-" | "*" | "/" | "max";
type Formula =
  | number
  | string
  | { operator: "floor" | "negate"; argument: Formula }
  | { operator: BinaryOperator; left: Formula; right: Formula };

type BonusTag =
  | { stat: string; operator: "gte" | "lte"; value: number }
  | { stat: "class_id"; operator: "in" | "not_in"; value: string[] };

type BonusOperation = "add" | "multiply" | "set";
type BonusEffect = { target: string; operation: BonusOperation } & (
  { value: number | boolean } | { formula: Formula }
);

export interface BonusRule {
  key: string;
  stat: string;
  description: string;
  tags: BonusTag[];
  effects: BonusEffect[];
}

export interface AppliedBonusRule {
  key: string;
  stat: string;
  description: string;
  effects: { target: string; operation: BonusOperation; value: number | boolean }[];
}

const identifierPattern = /^[a-z_][a-z0-9_]*$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseFormula(source: string): Formula | undefined {
  // Limit nesting and accept only numbers, variables, arithmetic, and the floor and max functions.
  if (source.length > 256) return undefined;
  const tokens = source.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z_][a-z0-9_]*|\S/gi) ?? [];
  let position = 0;

  function parens(): Formula {
    if (tokens[position++] !== "(") throw new SyntaxError();
    const expression = sum();
    if (tokens[position++] !== ")") throw new SyntaxError();
    return expression;
  }

  function factor(): Formula {
    const token = tokens[position];
    if (token === "(") return parens();
    position++;

    if (token === "floor") return { operator: "floor", argument: parens() };
    if (token === "max") {
      if (tokens[position++] !== "(") throw new SyntaxError();
      const left = sum();
      if (tokens[position++] !== ",") throw new SyntaxError();
      const right = sum();
      if (tokens[position++] !== ")") throw new SyntaxError();
      return { operator: "max", left, right };
    }
    if (token === "-") return { operator: "negate", argument: factor() };
    if (token === "+") return factor();
    if (token !== undefined && identifierPattern.test(token)) return token;
    const number = Number(token);
    if (Number.isFinite(number)) return number;
    throw new SyntaxError();
  }

  function binary(parseOperand: () => Formula, operators: readonly BinaryOperator[]): Formula {
    let left = parseOperand();
    let operator = tokens[position] as BinaryOperator;
    while (operators.includes(operator)) {
      position++;
      left = { operator, left, right: parseOperand() };
      operator = tokens[position] as BinaryOperator;
    }
    return left;
  }

  function product(): Formula {
    return binary(factor, ["*", "/"]);
  }

  function sum(): Formula {
    return binary(product, ["+", "-"]);
  }

  try {
    const parsed = sum();
    return position === tokens.length ? parsed : undefined;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

function normalizedClassId(value: unknown): string | undefined {
  const id = isRecord(value) ? value.$oid : value;
  return typeof id === "string" && id.trim() ? id.trim().toLowerCase() : undefined;
}

function parseTag(tag: unknown): BonusTag | undefined {
  if (!isRecord(tag) || typeof tag.stat !== "string" || !identifierPattern.test(tag.stat)) return undefined;
  const { stat, operator, value } = tag;
  if ((operator === "gte" || operator === "lte") && isFiniteNumber(value)) {
    return { stat, operator, value };
  }
  if (stat !== "class_id" || (operator !== "in" && operator !== "not_in") || !Array.isArray(value)) {
    return undefined;
  }
  const classes = value.map(normalizedClassId);
  if (classes.some((id) => id === undefined)) return undefined;
  return { stat, operator, value: classes as string[] };
}

function parseEffect(effect: unknown): BonusEffect | undefined {
  if (!isRecord(effect)) return undefined;
  const { target, operation, value, formula } = effect;
  if (typeof target !== "string" || !identifierPattern.test(target)
    || (operation !== "add" && operation !== "multiply" && operation !== "set")) return undefined;
  if (formula !== undefined) {
    const expression = typeof formula === "string" ? parseFormula(formula) : undefined;
    return expression !== undefined && value === undefined ? { target, operation, formula: expression } : undefined;
  }
  if (isFiniteNumber(value) || (operation === "set" && typeof value === "boolean")) return { target, operation, value };
  return undefined;
}

export function parseBonusRules(value: unknown): BonusRule[] | null {
  if (!Array.isArray(value)) return null;

  const rules: BonusRule[] = [];
  for (const group of value) {
    if (!isRecord(group) || typeof group.stat !== "string" || !identifierPattern.test(group.stat) || !Array.isArray(group.rules)) {
      return null;
    }
    for (const rule of group.rules) {
      if (!isRecord(rule) || typeof rule.key !== "string" || !rule.key.trim()
        || !Array.isArray(rule.tags) || !Array.isArray(rule.effects)) return null;

      const tags = rule.tags.map(parseTag);
      const effects = rule.effects.map(parseEffect);
      if (tags.some((tag) => tag === undefined) || effects.some((effect) => effect === undefined)) return null;
      rules.push({
        key: rule.key,
        stat: group.stat,
        description: typeof rule.rich_description === "string" ? rule.rich_description : "",
        tags: tags as BonusTag[],
        effects: effects as BonusEffect[],
      });
    }
  }
  return rules;
}

function variable(variables: Readonly<Record<string, number>>, name: string): number {
  return Object.hasOwn(variables, name) ? variables[name] : NaN;
}

function evaluateFormula(formula: Formula, variables: Readonly<Record<string, number>>): number {
  if (typeof formula === "number") return formula;
  if (typeof formula === "string") return variable(variables, formula);

  switch (formula.operator) {
    case "floor": return Math.floor(evaluateFormula(formula.argument, variables));
    case "negate": return -evaluateFormula(formula.argument, variables);
    case "+": return evaluateFormula(formula.left, variables) + evaluateFormula(formula.right, variables);
    case "-": return evaluateFormula(formula.left, variables) - evaluateFormula(formula.right, variables);
    case "max": return Math.max(evaluateFormula(formula.left, variables), evaluateFormula(formula.right, variables));
    case "*": return evaluateFormula(formula.left, variables) * evaluateFormula(formula.right, variables);
    case "/": return evaluateFormula(formula.left, variables) / evaluateFormula(formula.right, variables);
  }
}

export function evaluateConfiguredFormula(source: number | string, variables: Readonly<Record<string, number>>): number {
  const formula = typeof source === "number" ? source : parseFormula(source);
  return formula === undefined ? NaN : evaluateFormula(formula, variables);
}

export function evaluateBonusRules(
  rules: readonly BonusRule[],
  variables: Readonly<Record<string, number>>,
  classIds: readonly string[],
): AppliedBonusRule[] {
  const selectedClasses = new Set(classIds.map((id) => id.trim().toLowerCase()));
  return rules.flatMap(({ tags, effects, ...rule }) => {
    const matches = tags.every((tag) => {
      switch (tag.operator) {
        case "gte": return variable(variables, tag.stat) >= tag.value;
        case "lte": return variable(variables, tag.stat) <= tag.value;
        case "in": return tag.value.some((id) => selectedClasses.has(id));
        case "not_in": return tag.value.every((id) => !selectedClasses.has(id));
      }
    });
    if (!matches) return [];

    const applied = effects.flatMap((effect) => {
      const value = "formula" in effect ? evaluateFormula(effect.formula, variables) : effect.value;
      return typeof value === "boolean" || Number.isFinite(value)
        ? [{ target: effect.target, operation: effect.operation, value }]
        : [];
    });
    return [{ ...rule, effects: applied }];
  });
}

export function applyBonusNumber(base: number, rules: readonly AppliedBonusRule[], target: string): number;
export function applyBonusNumber(base: number | null, rules: readonly AppliedBonusRule[], target: string): number | null;
export function applyBonusNumber(base: number | null, rules: readonly AppliedBonusRule[], target: string): number | null {
  let total = base;
  for (const effect of rules.flatMap(({ effects }) => effects)) {
    if (effect.target !== target || typeof effect.value !== "number") continue;
    if (effect.operation === "set") {
      total = effect.value;
    } else if (total !== null) {
      const next = effect.operation === "add" ? total + effect.value : total * effect.value;
      if (Number.isFinite(next)) total = next;
    }
  }
  return total;
}

export function applyBonusFlag(base: boolean, rules: readonly AppliedBonusRule[], target: string): boolean {
  return rules.flatMap(({ effects }) => effects).reduce((current, effect) =>
    effect.target === target && effect.operation === "set" && typeof effect.value === "boolean" ? effect.value : current, base);
}
