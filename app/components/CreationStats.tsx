import { Badge, Button, Group, NumberInput, Paper, Select, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { CharacterScores, ConfigLevel, ConfigTrait } from "../config";
import {
  ATTRIBUTE_CREATION_MAX, ATTRIBUTE_CREATION_MIN, SKILL_CREATION_MAX, SKILL_CREATION_MIN,
  canChooseCreationTraits, getCreationProgression, getCreationSkillBudget, getCreationTraitChoices,
} from "../creation";
import type { RoundingMode } from "../math";
import { ATTRIBUTES, SKILL_GROUPS, type Character } from "../model";
import { traitBlock } from "../traits";
import { MarkdownPreview } from "./MarkdownPreview";

const traitCategoryLabels = new Map([
  ["general", "Общие"],
  ["rare", "Редкие"],
  ["epic", "Эпические"],
  ["legendary", "Легендарные"],
]);

type CreationStatsProps = {
  character: Character;
  scores: CharacterScores;
  catalog: readonly ConfigTrait[];
  levels: readonly ConfigLevel[];
  roundingMode: RoundingMode;
  onChange: (patch: Partial<Pick<Character, "attributes" | "skills" | "traitIds">>) => void;
};

function PointInput({ label, value, effectiveValue, min, max, onChange }: {
  label: string;
  value: number;
  effectiveValue: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [pending, setPending] = useState<number | string | null>(null);
  return (
    <NumberInput
      label={label}
      description={effectiveValue !== value ? `С учётом бонусов: ${effectiveValue}` : undefined}
      value={pending ?? value}
      min={min}
      max={max}
      allowNegative={false}
      allowDecimal={false}
      allowLeadingZeros={false}
      clampBehavior="none"
      onChange={(next) => {
        setPending(next);
        if (typeof next === "number" && Number.isInteger(next) && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setPending(null)}
    />
  );
}

export function CreationStats({ character, scores, catalog, levels, roundingMode, onChange }: CreationStatsProps) {
  const [selection, setSelection] = useState<string | null>(null);
  const budget = getCreationProgression(levels, character.level).statPoints;
  const spent = Object.values(character.attributes).reduce((sum, value) => sum + value, 0);
  const choices = getCreationTraitChoices(levels, character.level);
  const traitLimit = choices.reduce((total, choice) => total + choice.count, 0);
  const chosen = character.traitIds.flatMap((id) => {
    const trait = catalog.find((entry) => entry.id === id && entry.category !== "origin");
    return trait ? [trait] : [];
  });
  const available = catalog.filter(({ category, id }) => (
    category !== "origin" && !character.traitIds.includes(id) && choices.some((choice) => choice.categories.includes(category))
  ));
  const selected = available.find(({ id }) => id === selection);
  const blocked = selected && (traitBlock(character, selected, catalog, scores)
    ?? (canChooseCreationTraits([...chosen, selected], choices) ? null : "Для этой категории закончились доступные места."));

  return (
    <Stack gap="lg">
      <section aria-labelledby="creation-attributes-title">
        <Group justify="space-between" mb="xs" gap="xs">
          <Title id="creation-attributes-title" order={3} size="h4">Характеристики</Title>
          <Badge variant="light" color={spent > budget ? "red" : "violet"}>Очки: {spent} / {budget}</Badge>
        </Group>
        <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
          {ATTRIBUTES.map(({ key, label }) => {
            const value = character.attributes[key];
            const max = Math.min(ATTRIBUTE_CREATION_MAX, value + Math.max(0, budget - spent));
            return (
              <PointInput
                key={key}
                label={label}
                value={value}
                effectiveValue={scores[key].value}
                min={ATTRIBUTE_CREATION_MIN}
                max={max}
                onChange={(amount) => onChange({ attributes: { ...character.attributes, [key]: amount } })}
              />
            );
          })}
        </SimpleGrid>
      </section>

      <section aria-labelledby="creation-skills-title">
        <Title id="creation-skills-title" order={3} size="h4" mb="xs">Навыки</Title>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          {SKILL_GROUPS.map(({ attribute, skills }) => {
            const label = ATTRIBUTES.find(({ key }) => key === attribute)?.label;
            const budget = getCreationSkillBudget(character.attributes[attribute], skills.length, roundingMode);
            const spent = skills.reduce((sum, { key }) => sum + character.skills[key], 0);
            return (
              <Paper key={attribute} withBorder p="sm" className="sheet-panel">
                <Group justify="space-between" gap="xs" mb="xs">
                  <Title order={4} size="h5">{label}</Title>
                  <Badge variant="light" color={spent > budget ? "red" : "violet"}>Очки: {spent} / {budget}</Badge>
                </Group>
                <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
                  {skills.map(({ key, label }) => {
                    const value = character.skills[key];
                    const max = Math.min(SKILL_CREATION_MAX, value + Math.max(0, budget - spent));
                    return (
                      <PointInput
                        key={key}
                        label={label}
                        value={value}
                        effectiveValue={scores[key].value}
                        min={SKILL_CREATION_MIN}
                        max={max}
                        onChange={(amount) => onChange({ skills: { ...character.skills, [key]: amount } })}
                      />
                    );
                  })}
                </SimpleGrid>
              </Paper>
            );
          })}
        </SimpleGrid>
      </section>

      <Stack component="section" aria-labelledby="creation-traits-title" gap="sm">
        <Group justify="space-between" gap="xs">
          <Title id="creation-traits-title" order={3} size="h4">Черты</Title>
          {traitLimit > 0 && <Badge variant="light">Выбрано: {character.traitIds.length} / {traitLimit}</Badge>}
        </Group>
        {traitLimit === 0 && <Text size="sm" c="dimmed">На этом уровне дополнительные черты недоступны.</Text>}
        {choices.length > 0 && (
          <Group gap="xs">
            {choices.map(({ categories, count }, index) => (
              <Badge key={index} variant="outline">
                {categories.map((category) => traitCategoryLabels.get(category) ?? category).join(" / ")} · {count}
              </Badge>
            ))}
          </Group>
        )}
        {available.length > 0 && (
          <Select
            label="Черта"
            placeholder="Выберите черту"
            searchable
            clearable
            value={selected?.id ?? null}
            onChange={setSelection}
            data={available.map(({ id, name, category }) => ({
              value: id, label: `${name} · ${traitCategoryLabels.get(category) ?? category}`,
            }))}
          />
        )}
        {selected && (
          <Stack gap="xs">
            {selected.description && <MarkdownPreview markdown={selected.description} />}
            {selected.prerequisites && <MarkdownPreview markdown={selected.prerequisites} />}
            {blocked && <Text size="sm" c="orange.3">{blocked}</Text>}
            <Group>
              <Button
                type="button"
                disabled={!!blocked}
                onClick={() => {
                  onChange({ traitIds: [...character.traitIds, selected.id] });
                  setSelection(null);
                }}
              >Добавить черту</Button>
            </Group>
          </Stack>
        )}
        {character.traitIds.map((id) => {
          const trait = chosen.find((entry) => entry.id === id);
          const reason = trait && traitBlock(character, trait, catalog, scores);
          return (
            <Paper key={id} className="sheet-panel" withBorder p="sm">
              <Group justify="space-between" gap="sm">
                <Text fw={600}>{trait?.name ?? "Недоступная черта"}</Text>
                <Button
                  type="button"
                  variant="subtle"
                  size="compact-sm"
                  onClick={() => onChange({ traitIds: character.traitIds.filter((entry) => entry !== id) })}
                >Удалить черту</Button>
              </Group>
              {reason && <Text size="sm" c="orange.3" mt="xs">{reason}</Text>}
            </Paper>
          );
        })}
        {character.traitIds.length > 0 && !canChooseCreationTraits(chosen, choices) && (
          <Text size="sm" c="orange.3">Уберите лишние черты, чтобы уложиться в доступные места.</Text>
        )}
      </Stack>
    </Stack>
  );
}
