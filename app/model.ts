import { DEFAULT_ROUNDING_MODE, Divide, Subtract, type RoundingMode } from "./math";

export const ATTRIBUTE_MIN = 5;
export const ATTRIBUTE_MAX = 20;
export const SKILL_MIN = 3;
export const SKILL_MAX = 30;

export function formatRollModifier(score: number, roundingMode: RoundingMode = DEFAULT_ROUNDING_MODE): string {
  const roll = Divide(Subtract(score, 10), 2, roundingMode);
  return roll >= 0 ? `+${roll}` : String(roll);
}

export const ATTRIBUTES = [
  { key: "strength", label: "Strength", shortLabel: "STR" },
  { key: "dexterity", label: "Dexterity", shortLabel: "DEX" },
  { key: "constitution", label: "Constitution", shortLabel: "CON" },
  { key: "intelligence", label: "Intelligence", shortLabel: "INT" },
  { key: "wisdom", label: "Wisdom", shortLabel: "WIS" },
  { key: "charisma", label: "Charisma", shortLabel: "CHA" },
] as const;

export type AttributeKey = (typeof ATTRIBUTES)[number]["key"];

export const SKILL_GROUPS = [
  {
    attribute: "strength",
    skills: [{ key: "athletics", label: "Athletics" }],
  },
  {
    attribute: "dexterity",
    skills: [
      { key: "acrobatics", label: "Acrobatics" },
      { key: "sleightOfHand", label: "Sleight of Hand" },
      { key: "stealth", label: "Stealth" },
    ],
  },
  {
    attribute: "constitution",
    skills: [
      { key: "immunity", label: "Immunity" },
      { key: "balance", label: "Balance" },
      { key: "resistance", label: "Resistance" },
      { key: "tempering", label: "Tempering" },
    ],
  },
  {
    attribute: "intelligence",
    skills: [
      { key: "magic", label: "Magic" },
      { key: "religion", label: "Religion" },
      { key: "nature", label: "Nature" },
      { key: "history", label: "History" },
      { key: "investigation", label: "Investigation" },
      { key: "technology", label: "Technology" },
    ],
  },
  {
    attribute: "wisdom",
    skills: [
      { key: "medicine", label: "Medicine" },
      { key: "perception", label: "Perception" },
      { key: "insight", label: "Insight" },
      { key: "survival", label: "Survival" },
      { key: "animalHandling", label: "Animal Handling" },
    ],
  },
  {
    attribute: "charisma",
    skills: [
      { key: "deception", label: "Deception" },
      { key: "intimidation", label: "Intimidation" },
      { key: "performance", label: "Performance" },
      { key: "persuasion", label: "Persuasion" },
      { key: "charm", label: "Charm" },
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
  { key: "attack", label: "Attack roll" },
  { key: "actions", label: "Actions" },
  { key: "counter_actions", label: "Counteractions" },
  { key: "kd", label: "CD" },
  { key: "helmet_kd", label: "Head CD" },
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
