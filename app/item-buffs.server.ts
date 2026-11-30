import {
  ITEM_BUFF_CONDITION_OPERATORS, ITEM_BUFF_OPERATIONS, MAX_ITEM_BUFFS,
  type ItemBuff, type ItemBuffCondition, type ItemBuffDefinition, type ItemBuffOperation,
} from "./item-buffs";
import { isRecord, StorageError } from "./storage-json.server";

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,99}$/.test(value);
}

function operation(value: unknown): value is ItemBuffOperation {
  return ITEM_BUFF_OPERATIONS.some((entry) => entry === value);
}

function numberValue(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
}

function readIdentifiers(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length > MAX_ITEM_BUFFS || !value.every(identifier)) {
    throw new StorageError(`Некорректный список характеристик для «${label}».`);
  }
  return [...new Set(value)];
}

function readConditions(value: unknown, label: string): ItemBuffCondition[] {
  if (!Array.isArray(value) || value.length > MAX_ITEM_BUFFS) {
    throw new StorageError(`Некорректные условия бонуса «${label}».`);
  }
  return value.map((condition) => {
    if (!isRecord(condition) || !identifier(condition.stat)) {
      throw new StorageError(`Некорректные условия бонуса «${label}».`);
    }
    const operator = ITEM_BUFF_CONDITION_OPERATORS.find((entry) => entry === condition.operator);
    const operand = condition.value;
    if (!operator || (!numberValue(operand) && typeof operand !== "boolean" && (typeof operand !== "string" || operand.length > 100))) {
      throw new StorageError(`Некорректные условия бонуса «${label}».`);
    }
    return { stat: condition.stat, operator, value: operand };
  });
}

export function readItemBuffs(value: unknown, label: string): ItemBuff[] {
  if (!Array.isArray(value) || value.length > MAX_ITEM_BUFFS) {
    throw new StorageError(`В «${label}» должно быть не больше ${MAX_ITEM_BUFFS} бонусов.`);
  }
  return value.map((entry) => {
    if (!isRecord(entry) || !identifier(entry.tag) || !operation(entry.operation)
      || (entry.operation !== "disadvantage" && !numberValue(entry.value))
      || (entry.stat !== undefined && !identifier(entry.stat))) {
      throw new StorageError(`Некорректный бонус в «${label}».`);
    }
    const statChoices = entry.statChoices ?? entry.stat_choices;
    return {
      tag: entry.tag,
      operation: entry.operation,
      ...(entry.operation !== "disadvantage" && numberValue(entry.value) ? { value: entry.value } : {}),
      ...(entry.stat !== undefined ? { stat: entry.stat } : {}),
      ...(statChoices !== undefined ? { statChoices: readIdentifiers(statChoices, entry.tag) } : {}),
      ...(entry.conditions !== undefined ? { conditions: readConditions(entry.conditions, entry.tag) } : {}),
    };
  });
}

export function parseItemBuffDefinitions(entries: readonly Record<string, unknown>[]): ItemBuffDefinition[] {
  const seen = new Set<string>();
  return entries.map((entry) => {
    const { slug, target, operations } = entry;
    if (typeof entry.name !== "string" || !entry.name.trim() || !identifier(slug) || seen.has(slug) || !identifier(target)
      || !Array.isArray(operations) || operations.length === 0 || !operations.every(operation)) {
      throw new StorageError("Файл buffs.json содержит некорректное или повторяющееся описание бонуса.");
    }
    seen.add(slug);
    return {
      slug, target, name: entry.name.trim(), operations: [...new Set(operations)],
      allowedStats: entry.allowed_stats === undefined ? [] : readIdentifiers(entry.allowed_stats, slug),
    };
  });
}

export function itemBuffMatchesDefinition(buff: ItemBuff, definition: ItemBuffDefinition): boolean {
  const stats = definition.allowedStats;
  const choices = buff.statChoices ?? [];
  if (!definition.operations.includes(buff.operation) || choices.some((stat) => !stats.includes(stat))) return false;
  if (buff.stat !== undefined) return stats.includes(buff.stat) && (!choices.length || choices.includes(buff.stat));
  return stats.length === 0 || choices.length > 0;
}
