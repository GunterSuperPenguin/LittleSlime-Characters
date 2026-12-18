import { Badge, Group, NumberInput, Paper, SimpleGrid, Stack, Title } from "@mantine/core";
import { useState } from "react";
import type { CharacterScores, ConfigLevel, ConfigTrait } from "../../config/config";
import {
  attributeCreationMax,
  attributeCreationMin,
  skillCreationMax,
  skillCreationMin,
  getCreationProgression,
  getCreationSkillBudget,
  getCreationTraitChoices,
} from "./creation";
import type { RoundingMode } from "../../utils/math";
import { attributeDefinitions, skillGroups, type Character } from "../../models/character";
import { TraitCards } from "../character/trait-cards";

type CreationStatsProps = {
  character: Character;
  scores: CharacterScores;
  catalog: readonly ConfigTrait[];
  levels: readonly ConfigLevel[];
  roundingMode: RoundingMode;
  onChange: (patch: Partial<Pick<Character, "attributes" | "skills" | "traitIds">>) => void;
};

export function PointInput({ label, value, effectiveValue, min, max, onChange }: {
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
  const budget = getCreationProgression(levels, character.level).statPoints;
  const spent = Object.values(character.attributes).reduce((sum, value) => sum + value, 0);

  return (
    <Stack gap="lg">
      <section aria-labelledby="creation-attributes-title">
        <Group justify="space-between" mb="xs" gap="xs">
          <Title id="creation-attributes-title" order={3} size="h4">Характеристики</Title>
          <Badge variant="light" color={spent > budget ? "red" : "violet"}>Очки: {spent} / {budget}</Badge>
        </Group>
        <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
          {attributeDefinitions.map(({ key, label }) => {
            const value = character.attributes[key];
            const max = Math.min(attributeCreationMax, value + Math.max(0, budget - spent));
            return (
              <PointInput
                key={key}
                label={label}
                value={value}
                effectiveValue={scores[key].value}
                min={attributeCreationMin}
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
          {skillGroups.map(({ attribute, skills }) => {
            const label = attributeDefinitions.find(({ key }) => key === attribute)?.label;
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
                    const max = Math.min(skillCreationMax, value + Math.max(0, budget - spent));
                    return (
                      <PointInput
                        key={key}
                        label={label}
                        value={value}
                        effectiveValue={scores[key].value}
                        min={skillCreationMin}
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

      <TraitCards character={character} scores={scores} catalog={catalog}
        choices={getCreationTraitChoices(levels, character.level)} onChange={(traitIds) => onChange({ traitIds })} />
    </Stack>
  );
}
