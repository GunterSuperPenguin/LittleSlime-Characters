import type { ItemBuff } from "./item-buff";

export const itemQualities = [
  "None",
  "Proto",
  "Poor",
  "Standard",
  "High",
  "Magnificent",
  "Masterful",
  "Mythic",
];

export type InventoryFieldValue = string | number | boolean;
export type InventoryFieldOption = { value: string; label: string };
type InventoryFieldBase = { label: string; storage: "item" | "details" };
export type InventoryField = InventoryFieldBase & (
  | { type: "text" | "markdown"; defaultValue: string; maxLength: number; required?: boolean }
  | { type: "select"; defaultValue: string; options: InventoryFieldOption[] }
  | { type: "number"; defaultValue: number; min: number; max: number; allowDecimal: boolean }
  | { type: "checkbox"; defaultValue: boolean }
);

function numberField(label: string, storage: InventoryFieldBase["storage"] = "item", allowDecimal = false) {
  return { type: "number", storage, label, defaultValue: 0, min: 0, max: Number.MAX_SAFE_INTEGER, allowDecimal } as const;
}

function textDetail(label: string) {
  return { type: "text", storage: "details", label, defaultValue: "", maxLength: 100 } as const;
}

function checkField(label: string, storage: InventoryFieldBase["storage"] = "item") {
  return { type: "checkbox", storage, label, defaultValue: false } as const;
}

export function inventoryOptions(labels: Record<string, string>): InventoryFieldOption[] {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

function selectDetail(label: string, choices: InventoryFieldOption[], emptyLabel = "Не указано") {
  return { type: "select" as const, storage: "details" as const, label, defaultValue: "", options: [{ value: "", label: emptyLabel }, ...choices] };
}

const qualityLabels = ["Нет", "Прото", "Плохое", "Стандартное", "Высокое", "Великолепное", "Мастерское", "Мифическое"];

const detailFields = {
  weaponGroup: selectDetail("Группа оружия", inventoryOptions({ blades: "Клинки", axes: "Топоры", piercing: "Колющее", bludgeoning: "Дробящее", ranged: "Дальнобойное", special: "Особое" })),
  hands: numberField("Количество рук", "details"),
  handling: selectDetail("Обращение", inventoryOptions({ light: "Лёгкое", heavy: "Тяжёлое" })),
  reachSticks: numberField("Досягаемость в палках", "details", true),
  rangeSticks: numberField("Дальность без штрафа в палках", "details", true),
  armorType: selectDetail("Тип брони", []),
  armorLayer: selectDetail("Слой брони", inventoryOptions({ under: "Нижний", main: "Основной", over: "Верхний" }), "Автоматически"),
  protectionGrade: selectDetail("Степень защиты", inventoryOptions({ light: "Лёгкая", medium: "Средняя", heavy: "Тяжёлая" })),
  coverage: textDetail("Покрытие"),
  raisedVisorCoverage: textDetail("Покрытие с поднятым забралом"),
  material: textDetail("Материал"),
  size: textDetail("Размер"),
  mount: textDetail("Крепление"),
  deployAsCover: checkField("Используется как укрытие", "details"),
  volumeLiters: numberField("Объём в литрах", "details", true),
  capacityMagicBullets: numberField("Вместимость магических пуль", "details"),
  unlimitedCapacity: checkField("Неограниченная вместимость", "details"),
  efficiencyMultiplier: { ...numberField("Множитель эффективности", "details", true), defaultValue: 1 },
  maxQuantity: numberField("Предельное количество", "details"),
  beltSlots: numberField("Ячейки пояса", "details"),
  bonusActionUses: numberField("Использований бонусным действием", "details"),
} satisfies Record<string, InventoryField>;

export const inventoryFields = {
  name: { type: "text", storage: "item", label: "Название", defaultValue: "", maxLength: 100, required: true },
  quantity: { ...numberField("Количество"), defaultValue: 1, min: 1 },
  weight: numberField("Вес единицы", "item", true),
  equipped: checkField("Экипировано"),
  description: { type: "markdown", storage: "item", label: "Описание", defaultValue: "", maxLength: 4000 },
  quality: { type: "select", storage: "item", label: "Качество", defaultValue: "Standard", options: itemQualities.map((value, index) => ({ value, label: qualityLabels[index] })) },
  armorClass: numberField("КД"),
  slashing: numberField("Рубящий урон"),
  piercing: numberField("Колющий урон"),
  bludgeoning: numberField("Дробящий урон"),
  severity: numberField("Тяжесть"),
  cooldown: numberField("Базовая перезарядка"),
  axeBlade: checkField("Лезвие топора"),
  ...detailFields,
} satisfies Record<string, InventoryField>;

export type InventoryFieldKey = keyof typeof inventoryFields;
export type InventoryDetailKey = keyof typeof detailFields;

export interface InventoryItem {
  id: string;
  templateId?: string;
  name: string;
  category: string;
  quantity: number;
  weight: number;
  equipped: boolean;
  description: string;
  quality: string;
  armorClass: number;
  slashing: number;
  piercing: number;
  bludgeoning: number;
  severity: number;
  cooldown: number;
  axeBlade: boolean;
  buffs?: ItemBuff[];
  ignoresArmorTypePenalties?: boolean;
  details?: Partial<Record<InventoryDetailKey, InventoryFieldValue>>;
}
