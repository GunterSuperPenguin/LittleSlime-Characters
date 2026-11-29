import { Add, CALCULATION_PRECISION, DEFAULT_ROUNDING_MODE, Divide, Subtract, type RoundingMode } from "./math";

export const ATTRIBUTE_MIN = 5;
export const ATTRIBUTE_MAX = 20;
export const SKILL_MIN = 3;
export const SKILL_MAX = 30;

export function formatRollModifier(score: number, roundingMode: RoundingMode = DEFAULT_ROUNDING_MODE, rollBonus = 0): string {
  const difference = Subtract(score, 10, roundingMode, CALCULATION_PRECISION);
  const baseRoll = Divide(difference, 2, roundingMode, CALCULATION_PRECISION);
  const roll = Add(baseRoll, rollBonus, roundingMode);
  return roll >= 0 ? `+${roll}` : String(roll);
}

export const ATTRIBUTES = [
  { key: "strength", label: "Сила", shortLabel: "СИЛ", englishLabel: "Strength" },
  { key: "dexterity", label: "Ловкость", shortLabel: "ЛОВ", englishLabel: "Dexterity" },
  { key: "constitution", label: "Телосложение", shortLabel: "ТЕЛ", englishLabel: "Constitution" },
  { key: "intelligence", label: "Интеллект", shortLabel: "ИНТ", englishLabel: "Intelligence" },
  { key: "wisdom", label: "Мудрость", shortLabel: "МДР", englishLabel: "Wisdom" },
  { key: "charisma", label: "Харизма", shortLabel: "ХАР", englishLabel: "Charisma" },
] as const;

export type AttributeKey = (typeof ATTRIBUTES)[number]["key"];

export const SKILL_GROUPS = [
  {
    attribute: "strength",
    skills: [{ key: "athletics", label: "Атлетика", englishLabel: "Athletics" }],
  },
  {
    attribute: "dexterity",
    skills: [
      { key: "acrobatics", label: "Акробатика", englishLabel: "Acrobatics" },
      { key: "sleightOfHand", label: "Ловкость рук", englishLabel: "Sleight of Hand" },
      { key: "stealth", label: "Скрытность", englishLabel: "Stealth" },
    ],
  },
  {
    attribute: "constitution",
    skills: [
      { key: "immunity", label: "Иммунитет", englishLabel: "Immunity" },
      { key: "balance", label: "Баланс", englishLabel: "Balance" },
      { key: "resistance", label: "Стойкость", englishLabel: "Resistance" },
      { key: "tempering", label: "Закалка", englishLabel: "Tempering" },
    ],
  },
  {
    attribute: "intelligence",
    skills: [
      { key: "magic", label: "Магия", englishLabel: "Magic" },
      { key: "religion", label: "Религия", englishLabel: "Religion" },
      { key: "nature", label: "Природа", englishLabel: "Nature" },
      { key: "history", label: "История", englishLabel: "History" },
      { key: "investigation", label: "Расследование", englishLabel: "Investigation" },
      { key: "technology", label: "Технология", englishLabel: "Technology" },
    ],
  },
  {
    attribute: "wisdom",
    skills: [
      { key: "medicine", label: "Медицина", englishLabel: "Medicine" },
      { key: "perception", label: "Восприятие", englishLabel: "Perception" },
      { key: "insight", label: "Проницательность", englishLabel: "Insight" },
      { key: "survival", label: "Выживание", englishLabel: "Survival" },
      { key: "animalHandling", label: "Уход за животными", englishLabel: "Animal Handling" },
    ],
  },
  {
    attribute: "charisma",
    skills: [
      { key: "deception", label: "Обман", englishLabel: "Deception" },
      { key: "intimidation", label: "Запугивание", englishLabel: "Intimidation" },
      { key: "performance", label: "Выступление", englishLabel: "Performance" },
      { key: "persuasion", label: "Убеждение", englishLabel: "Persuasion" },
      { key: "charm", label: "Очарование", englishLabel: "Charm" },
    ],
  },
] as const;

export type SkillKey = (typeof SKILL_GROUPS)[number]["skills"][number]["key"];

export const ITEM_CATEGORIES = ["Gear", "Weapon", "Armor", "Consumable", "Treasure", "Other"];
export const ITEM_QUALITIES = ["None", "Proto", "Poor", "Standard", "High", "Magnificent", "Masterful", "Mythic"];

export interface InventoryItem {
  id: string;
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
}

export interface CustomAbility {
  id: string;
  name: string;
  description: string;
}

export interface Spell {
  id: string;
  name: string;
  description: string;
  level: number | null;
  school: string;
  type: string;
  damage: number | null;
}

export const JOURNAL_ALIGNMENTS = ["left", "center", "right", "justify"] as const;
export const JOURNAL_FONTS = ["sans", "serif", "monospace"] as const;
export const JOURNAL_FONT_MIN = 12;
export const JOURNAL_FONT_MAX = 32;

export interface JournalNote {
  id: string;
  title: string;
  markdown: string;
  alignment: (typeof JOURNAL_ALIGNMENTS)[number];
  fontSize: number;
  fontFamily: (typeof JOURNAL_FONTS)[number];
}

export const COMBAT_FIELDS = [
  { key: "attack", label: "Ролл атаки" },
  { key: "actions", label: "Действия" },
  { key: "counter_actions", label: "Контрдействия" },
  { key: "kd", label: "КД" },
  { key: "helmet_kd", label: "КД головы" },
] as const;

export interface Character {
  id: string;
  name: string;
  ancestry: string;
  characterClass: string;
  level: number;
  health: number;
  attack?: number | null;
  actions?: number | null;
  counter_actions?: number | null;
  kd?: number | null;
  helmet_kd?: number | null;
  attributes: Record<AttributeKey, number>;
  skills: Record<SkillKey, number>;
  inventory: InventoryItem[];
  abilities: CustomAbility[];
  backstoryId: string | null;
  traitIds: string[];
  journal: JournalNote[];
  spells: Spell[];
  activeSpellIds: string[];
}
