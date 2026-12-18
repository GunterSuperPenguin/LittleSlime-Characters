import type { CharacterScores, ConfigTrait } from "../../config/config";
import { attributeDefinitions, skillGroups, type Character } from "../../models/character";

export function traitBlock(character: Character, trait: ConfigTrait, catalog: readonly ConfigTrait[], characterScores: CharacterScores): string | null {
  const scores = new Map<string, { label: string; value: number }>();
  const level = { label: "Уровень", value: character.level };
  scores.set("level", level);
  scores.set("уровень", level);
  for (const { key, label, englishLabel } of attributeDefinitions) {
    const score = { label, value: characterScores[key].value };
    scores.set(label.toLowerCase(), score);
    scores.set(englishLabel.toLowerCase(), score);
  }
  for (const { skills } of skillGroups) {
    for (const { key, label, englishLabel } of skills) {
      const score = { label, value: characterScores[key].value };
      scores.set(label.toLowerCase(), score);
      scores.set(englishLabel.toLowerCase(), score);
    }
  }

  const source = trait.prerequisites.replace(/\*\*/g, "").trim();
  const backstory = catalog.find(({ id, category }) => id === character.backstoryId && category === "origin");
  for (const clause of source.split(/\s*(?:[.;]|\s+и\s+|\s+and\s+)\s*/iu).filter(Boolean)) {
    const limit = /^(.+?)\s*(>=|<=|≥|≤)\s*(\d+)$/u.exec(clause);
    if (limit) {
      const score = scores.get(limit[1].trim().toLowerCase());
      if (score === undefined) return "Это требование нельзя проверить по листу персонажа.";
      const down = limit[2] === "≤" || limit[2] === "<=";
      const threshold = Number(limit[3]);
      if (down ? score.value > threshold : score.value < threshold) {
        return `Требование: ${score.label} ${down ? "≤" : "≥"} ${limit[3]}.`;
      }
      continue;
    }
    if (/^(?:происхождение|backstory)\s+«[^»]+»(?:\s+или\s+«[^»]+»)*$/iu.test(clause)) {
      const names = [...clause.matchAll(/«([^»]+)»/gu)].map((entry) => entry[1].toLowerCase());
      if (!backstory || !names.includes(backstory.name.toLowerCase())) {
        return `Требование: ${clause.replace(/^backstory\b/iu, "Происхождение")}.`;
      }
      continue;
    }
    const spells = /^Доступ к (запрещённым )?заклинаниям\s+(\d+)-го круга или выше$/iu.exec(clause);
    if (spells && character.spells.some(({ level, type }) => level !== null && level >= Number(spells[2])
      && (!spells[1] || type === "forbidden"))) continue;
    return "Это требование нельзя проверить по листу персонажа.";
  }
  return null;
}
