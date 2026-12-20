import type { StatusEffect } from "../features/damage/damage-config";
import type { Equipment } from "../features/inventory/equipment";
import { add, calculationPrecision, defaultRoundingMode, divide, subtract, type RoundingMode } from "../utils/math";
import type { InventoryItem } from "./inventory";

export const attributeMin = 4;
export const scoreMax = 30;
export const attributeMax = scoreMax;
export const skillMin = 3;
export const skillMax = scoreMax;

export function calculateRollModifier(
  score: number,
  roundingMode: RoundingMode,
  rollBonus: number,
  rollOverride?: number
): number {
  if (rollOverride !== undefined) return rollOverride;
  const difference = subtract(score, 10, roundingMode, calculationPrecision);
  const baseRoll = divide(difference, 2, roundingMode, calculationPrecision);
  return add(baseRoll, rollBonus, roundingMode);
}

export function formatRollModifier(
  score: number,
  roundingMode: RoundingMode = defaultRoundingMode,
  rollBonus = 0,
  rollOverride?: number
): string {
  const roll = calculateRollModifier(
    score,
    roundingMode,
    rollBonus,
    rollOverride
  );
  return roll >= 0 ? `+${roll}` : String(roll);
}

export const attributeDefinitions = [
  {
    key: "strength",
    label: "Сила",
    shortLabel: "СИЛ",
    englishLabel: "Strength",
  },
  {
    key: "dexterity",
    label: "Ловкость",
    shortLabel: "ЛОВ",
    englishLabel: "Dexterity",
  },
  {
    key: "constitution",
    label: "Телосложение",
    shortLabel: "ТЕЛ",
    englishLabel: "Constitution",
  },
  {
    key: "intelligence",
    label: "Интеллект",
    shortLabel: "ИНТ",
    englishLabel: "Intelligence",
  },
  {
    key: "wisdom",
    label: "Мудрость",
    shortLabel: "МДР",
    englishLabel: "Wisdom",
  },
  {
    key: "charisma",
    label: "Харизма",
    shortLabel: "ХАР",
    englishLabel: "Charisma",
  },
] as const;

export type AttributeKey = (typeof attributeDefinitions)[number]["key"];

export const skillGroups = [
  {
    attribute: "strength",
    skills: [
      { key: "athletics", label: "Атлетика", englishLabel: "Athletics" },
    ],
  },
  {
    attribute: "dexterity",
    skills: [
      { key: "acrobatics", label: "Акробатика", englishLabel: "Acrobatics" },
      {
        key: "sleightOfHand",
        label: "Ловкость рук",
        englishLabel: "Sleight of Hand",
      },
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
      {
        key: "investigation",
        label: "Расследование",
        englishLabel: "Investigation",
      },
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
      {
        key: "animalHandling",
        label: "Уход за животными",
        englishLabel: "Animal Handling",
      },
    ],
  },
  {
    attribute: "charisma",
    skills: [
      { key: "deception", label: "Обман", englishLabel: "Deception" },
      {
        key: "intimidation",
        label: "Запугивание",
        englishLabel: "Intimidation",
      },
      { key: "performance", label: "Выступление", englishLabel: "Performance" },
      { key: "persuasion", label: "Убеждение", englishLabel: "Persuasion" },
      { key: "charm", label: "Очарование", englishLabel: "Charm" },
    ],
  },
] as const;

// Athletics follows Strength and never consumes a skill allocation.
export const allocatedSkillGroups = skillGroups.filter(({ attribute }) => attribute !== "strength");

export type SkillKey = (typeof skillGroups)[number]["skills"][number]["key"];

export const coinDenominations = [
  { key: "platinum", label: "Платина" },
  { key: "gold", label: "Золото" },
  { key: "silver", label: "Серебреник" },
  { key: "copper", label: "Медяк" },
] as const;
export const maxWalletCoins = 1000;
export const coinsPerWeightUnit = 10;

export type CoinDenomination = (typeof coinDenominations)[number]["key"];
export type Wallet = Record<CoinDenomination, number>;

export function createEmptyWallet(): Wallet {
  return { platinum: 0, gold: 0, silver: 0, copper: 0 };
}

export function countWalletCoins(wallet: Wallet): number {
  return coinDenominations.reduce((total, { key }) => total + wallet[key], 0);
}

export function calculateWalletWeight(wallet: Wallet): number {
  return countWalletCoins(wallet) / coinsPerWeightUnit;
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

export const journalAlignments = [
  "left",
  "center",
  "right",
  "justify",
] as const;
export const journalFonts = ["sans", "serif", "monospace"] as const;
export const journalFontMin = 12;
export const journalFontMax = 32;

export interface JournalNote {
  id: string;
  title: string;
  markdown: string;
  alignment: (typeof journalAlignments)[number];
  fontSize: number;
  fontFamily: (typeof journalFonts)[number];
}

export type ClassDevelopment = { branchId: string; rank: number };

export interface Character {
  id: string;
  configId?: string;
  name: string;
  avatar?: string | null;
  ancestry: string;
  characterClass: string;
  classDevelopment?: ClassDevelopment[];
  level: number;
  health: number;
  maxHealthLoss?: number;
  statusEffects?: StatusEffect[];
  attributes: Record<AttributeKey, number>;
  skills: Record<SkillKey, number>;
  wallet: Wallet;
  inventory: InventoryItem[];
  equipment?: Equipment;
  abilities: CustomAbility[];
  backstoryId: string | null;
  traitIds: string[];
  journal: JournalNote[];
  spells: Spell[];
  activeSpellIds: string[];
}

export function setBaseAttribute(character: Pick<Character, "attributes" | "skills">, key: AttributeKey, value: number) {
  return {
    attributes: { ...character.attributes, [key]: value },
    skills: key === "strength" ? { ...character.skills, athletics: value } : character.skills,
  };
}

export type CharacterCreationDraft = Pick<Character,
  | "name" | "avatar" | "ancestry" | "characterClass" | "level" | "backstoryId"
  | "classDevelopment" | "attributes" | "skills" | "traitIds" | "wallet" | "inventory"
>;
