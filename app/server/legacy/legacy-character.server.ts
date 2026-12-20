import { randomUUID } from "node:crypto";
import { basename } from "node:path";
import { calculateCharacterRules } from "../../features/character/character-rules";
import type { LoadedConfig } from "../../config/config.server";
import { findConfigIdentity, normalizeConfigIdentity, type ConfigIdentity } from "../../config/config";
import { convertLegacyInventory, legacyScoreKeys } from "./legacy-inventory.server";
import { readLegacyNoteRtf } from "./legacy-notes.server";
import { defaultRoundingMode } from "../../utils/math";
import {
  attributeDefinitions,
  attributeMin,
  attributeMax,
  coinDenominations,
  maxWalletCoins,
  skillGroups,
  skillMin,
  skillMax,
  createEmptyWallet,
  type Character,
  type ClassDevelopment,
  type JournalNote,
} from "../../models/character";
import { getRoundingMode, listConfigs, loadConfig } from "../storage/config-store.server";
import { isRecord, StorageError } from "../storage/storage-json.server";

const gunterClasses = [
  "Воин", "Изобретатель", "Рейнджер", "Плут", "Жрец", "Маг", "Клятвопреступник",
  "Паладин", "Бард", "Колдун", "Друид", "Варвар",
];
const gunterRaces = [
  "Человек", "Орк", "Полурослик", "Кованный (Духовный)", "Кованный (БЕЗдуховный)", "Гном",
  "Табакси", "Эльф", "Дженази", "Голиаф", "Полуэльф", "Полуорк", "Гифф", "Катусовидный",
  "Повелитель времени", "Грунг",
];

const convertedFields = new Set([
  "Name", "SelectedRepository", "SelectedClass", "SelectedRace", "Level", "Damage", "Characterisitics",
  "CustomSkills", "ClassTreeGrid", "Inventory", "CurrentCastsNames", "Copper", "Silver", "Gold", "Platinum",
]);

function legacyText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function integer(value: unknown, fallback: number): number {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isSafeInteger(number) ? number : fallback;
}

function array(value: unknown, field: string): unknown[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new StorageError(`Некорректное поле «${field}» в старом сохранении.`);
  return value;
}

function orderedIdentity(
  index: number,
  identities: readonly ConfigIdentity[],
  records: readonly Record<string, unknown>[],
) {
  return identities.find((_, position) => integer(records[position]?.sort_order, position) === index);
}

function spellTitle(value: string) {
  return value.replace(/\(@\)/g, "").replace(/\s*\((?=[^)]*(?:СМТ|ВРБ|ВЗЛТ|М[ТT]))[^)]*\)/giu, "").trim();
}

function note(title: string, markdown: string): JournalNote {
  return { id: randomUUID(), title: title.slice(0, 100), markdown, alignment: "left", fontSize: 16, fontFamily: "sans" };
}

export async function convertLegacyCharacter(
  value: unknown,
  notes: readonly { name: string; bytes: Buffer }[],
): Promise<Record<string, unknown>> {
  if (!isRecord(value) || !legacyText(value.Name) || !Array.isArray(value.Characterisitics)) {
    throw new StorageError("Config.json не содержит данные персонажа старого формата.");
  }

  const repository = legacyText(value.SelectedRepository);
  const gunter = ["гунер", "gunter", "dnd-configs-gunter"].includes(normalizeConfigIdentity(repository));
  const configs = repository ? await listConfigs() : [];
  const selected = configs.find(({ id, name }) => [id, name].some((entry) =>
    normalizeConfigIdentity(entry) === normalizeConfigIdentity(repository)
  )) ?? (gunter ? configs.find(({ id }) => id === "dnd-configs-gunter" || id.startsWith("dnd-configs-gunter-")) : undefined);
  const config: LoadedConfig | undefined = selected ? await loadConfig(selected.id) : undefined;
  const rounding = await getRoundingMode() ?? config?.roundingMode ?? defaultRoundingMode;
  const classIndex = integer(value.SelectedClass, -1);
  const raceIndex = integer(value.SelectedRace, -1);
  const oldClassName = gunter ? gunterClasses[classIndex] : undefined;
  const oldRaceName = gunter ? gunterRaces[raceIndex] : undefined;
  const characterClass = oldClassName ? findConfigIdentity(config?.classes ?? [], oldClassName)
    : orderedIdentity(classIndex, config?.classes ?? [], config?.classRecords ?? []);
  const race = oldRaceName ? findConfigIdentity(config?.races ?? [], oldRaceName)
    : orderedIdentity(raceIndex, config?.races ?? [], config?.raceRecords ?? []);
  const corrections: Record<string, unknown> = {};

  const rawScores = value.Characterisitics;
  const attributes = Object.fromEntries(attributeDefinitions.map(({ key, label }) => {
    const raw = integer(rawScores[legacyScoreKeys.indexOf(key)], attributeMin);
    const score = Math.max(attributeMin, Math.min(attributeMax, raw));
    if (score !== raw) corrections[label] = raw;
    return [key, score];
  })) as Character["attributes"];
  const skills = Object.fromEntries(skillGroups.flatMap(({ skills }) => skills.map(({ key, label }) => {
    const raw = integer(rawScores[legacyScoreKeys.indexOf(key)], skillMin);
    const score = key === "athletics" ? attributes.strength : Math.max(skillMin, Math.min(skillMax, raw));
    if (score !== raw) corrections[label] = raw;
    return [key, score];
  }))) as Character["skills"];

  const wallet = createEmptyWallet();
  let walletSpace = maxWalletCoins;
  for (const { key, label } of coinDenominations) {
    const source = key[0].toUpperCase() + key.slice(1);
    const count = integer(value[source], 0);
    wallet[key] = Math.max(0, Math.min(walletSpace, count));
    walletSpace -= wallet[key];
    if (wallet[key] !== count) corrections[label] = count;
  }

  const branches = new Map<string, ClassDevelopment>();
  const unmatchedBranches: unknown[] = [];
  for (const entry of array(value.ClassTreeGrid, "ClassTreeGrid")) {
    if (!isRecord(entry)) continue;
    const points = integer(entry.TreeLevel, 0);
    if (points <= 0) continue;
    const branch = characterClass?.branches.find(({ name }) => normalizeConfigIdentity(name) === normalizeConfigIdentity(legacyText(entry.TreeName)));
    const tier = branch?.tiers[Math.min(points, branch.tiers.length) - 1];
    if (branch && tier) {
      const current = branches.get(branch.id)?.rank ?? 0;
      branches.set(branch.id, { branchId: branch.id, rank: Math.max(tier.rank, current) });
    }
    if (!branch || points > branch.tiers.length) unmatchedBranches.push(entry);
  }

  const spellsByName = new Map(config?.spells.map((spell) => [normalizeConfigIdentity(spellTitle(spell.name)), spell]));
  const spellIds = new Set<string>();
  const spells = [...new Set(array(value.CurrentCastsNames, "CurrentCastsNames").map(legacyText).filter(Boolean))].map((name) => {
    const spell = spellsByName.get(normalizeConfigIdentity(spellTitle(name)));
    if (spell && !spellIds.has(spell.id)) {
      spellIds.add(spell.id);
      return spell;
    }
    return spell ? { ...spell, id: randomUUID(), name }
      : { id: randomUUID(), name, description: "", level: null, school: "", type: "", damage: null };
  });

  const journal = [...notes].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map(({ name, bytes }) =>
    note(basename(name).replace(/\.rtf$/i, ""), readLegacyNoteRtf(bytes))
  );
  const remaining = Object.fromEntries(Object.entries(value).filter(([key, data]) =>
    !convertedFields.has(key) && data != null && data !== "" && (!Array.isArray(data) || data.length > 0)
  ));
  if (Object.keys(corrections).length) remaining["Исходные значения вне текущих пределов"] = corrections;
  if (unmatchedBranches.length) remaining["Неполностью сопоставленные ветви класса"] = unmatchedBranches;
  if (repository && !selected) remaining["Исходная система"] = repository;
  if (!characterClass && !oldClassName && classIndex >= 0) remaining.SelectedClass = classIndex;
  if (!race && !oldRaceName && raceIndex >= 0) remaining.SelectedRace = raceIndex;
  if (Object.keys(remaining).length) {
    // Format each field separately to keep deeply nested legacy settings compact.
    let importNotes: string[];
    try {
      importNotes = Object.entries(remaining).map(([key, data]) => `    ${JSON.stringify(key)}: ${JSON.stringify(data)}`);
    } catch {
      throw new StorageError("В старом сохранении слишком глубокая вложенность настроек.");
    }
    const parts: string[] = [];
    let part = "";
    for (const line of importNotes) {
      if (part && part.length + line.length + 1 > 100000) {
        parts.push(part);
        part = "";
      }
      if (line.length >= 100000) {
        for (let offset = 0; offset < line.length; offset += 99000) {
          parts.push(`    ${line.slice(offset, offset + 99000)}`);
        }
      } else {
        part += `${line}\n`;
      }
    }
    if (part) parts.push(part);
    journal.push(...parts.map((markdown, index) => note(
      parts.length === 1 ? "Данные из старого сохранения" : `Данные из старого сохранения (${index + 1})`,
      markdown,
    )));
  }

  const character: Character = {
    id: "",
    ...(selected ? { configId: selected.id } : {}),
    name: legacyText(value.Name).slice(0, 100),
    ancestry: race?.name ?? oldRaceName ?? "",
    characterClass: characterClass?.name ?? oldClassName ?? "",
    level: Math.max(1, Math.min(999, integer(value.Level, 1))),
    health: 0,
    attributes, skills, wallet, spells, journal,
    inventory: convertLegacyInventory(value.Inventory, config?.inventory),
    abilities: array(value.CustomSkills, "CustomSkills").flatMap((entry) => {
      if (!isRecord(entry) || !legacyText(entry.Name)) return [];
      const origin = legacyText(entry.Origin);
      const description = legacyText(entry.Description);
      return [{
        id: randomUUID(), name: legacyText(entry.Name).slice(0, 100),
        description: (origin && origin !== "Своя" ? `Источник: ${origin}\n\n${description}` : description).slice(0, 20000),
      }];
    }),
    classDevelopment: [...branches.values()],
    activeSpellIds: [],
    backstoryId: null,
    traitIds: [],
  };
  const maxHealth = calculateCharacterRules(character, race, characterClass, config?.bonuses ?? [], rounding, config?.inventory).maxHealth;
  const damage = integer(value.Damage, 0);
  character.health = Math.max(Number.MIN_SAFE_INTEGER, Math.min(Number.MAX_SAFE_INTEGER, maxHealth - damage));
  return { ...character, classDevelopmentRankBase: 1 };
}
