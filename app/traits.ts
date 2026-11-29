import type { ConfigTrait } from "./config";
import { ATTRIBUTES, SKILL_GROUPS, type Character } from "./model";

const aliases = [
  ["сила", "strength"], ["ловкость", "dexterity"], ["телосложение", "constitution"],
  ["интеллект", "intelligence"], ["мудрость", "wisdom"], ["харизма", "charisma"],
  ["атлетика", "athletics"], ["скрытность", "stealth"], ["медицина", "medicine"],
  ["баланс", "balance"], ["выживание", "survival"], ["уровень", "level"],
];

export function traitBlock(character: Character, trait: ConfigTrait, catalog: readonly ConfigTrait[]): string | null {
  const scores = new Map<string, number>([["level", character.level]]);
  for (const { key, label } of ATTRIBUTES) scores.set(label.toLowerCase(), character.attributes[key]);
  for (const { skills } of SKILL_GROUPS) {
    for (const { key, label } of skills) scores.set(label.toLowerCase(), character.skills[key]);
  }
  for (const [alias, label] of aliases) {
    const value = scores.get(label);
    if (value !== undefined) scores.set(alias, value);
  }

  const source = trait.prerequisites.replace(/\*\*/g, "").trim();
  const backstory = catalog.find(({ id, category }) => id === character.backstoryId && category === "origin");
  for (const clause of source.split(/\s*(?:[.;]|\s+и\s+|\s+and\s+)\s*/iu).filter(Boolean)) {
    const limit = /^(.+?)\s*(>=|<=|≥|≤)\s*(\d+)$/u.exec(clause);
    if (limit) {
      const score = scores.get(limit[1].trim().toLowerCase());
      if (score === undefined) return "This requirement cannot be verified from the character sheet.";
      const down = limit[2] === "≤" || limit[2] === "<=";
      if (down ? score > Number(limit[3]) : score < Number(limit[3])) return `Requires ${clause}.`;
      continue;
    }
    if (/^(?:происхождение|backstory)\s+«[^»]+»(?:\s+или\s+«[^»]+»)*$/iu.test(clause)) {
      const names = [...clause.matchAll(/«([^»]+)»/gu)].map((entry) => entry[1].toLowerCase());
      if (!backstory || !names.includes(backstory.name.toLowerCase())) return `Requires ${clause}.`;
      continue;
    }
    const spells = /^Доступ к (запрещённым )?заклинаниям\s+(\d+)-го круга или выше$/iu.exec(clause);
    if (spells && character.spells.some(({ level, type }) => level !== null && level >= Number(spells[2])
      && (!spells[1] || type === "forbidden"))) continue;
    return "This requirement cannot be verified from the character sheet.";
  }
  return null;
}
