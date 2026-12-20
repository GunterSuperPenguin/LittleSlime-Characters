import { Badge, Group, NumberInput, Paper, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { CharacterScores, ConfigLevel, ConfigTrait } from "../../config/config";
import { getCreationAllocation, getCreationTraitChoices } from "./creation";
import type { RoundingMode } from "../../utils/math";
import { attributeDefinitions, attributeMax, attributeMin, setBaseAttribute, skillMax, skillMin, type Character } from "../../models/character";
import { TraitCards } from "../character/trait-cards";

type CreationStatsProps = {
  character: Character;
  scores: CharacterScores;
  traitScores?: CharacterScores;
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
      isAllowed={({ floatValue }) => floatValue === undefined || floatValue <= max}
      onChange={(next) => {
        setPending(next);
        if (typeof next === "number" && Number.isSafeInteger(next) && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => setPending(null)}
    />
  );
}

function remainingMax(value: number, cap: number, spent: number, budget?: number) {
  return budget === undefined ? cap : Math.min(cap, value + Math.max(0, budget - spent));
}

function Remaining({ spent, budget }: { spent: number; budget?: number }) {
  if (budget === undefined) return null;
  return (
    <Badge variant="light" color={spent > budget ? "red" : "violet"} aria-live="polite">
      {spent > budget ? `Превышение: ${spent - budget}` : `Осталось: ${budget - spent} из ${budget}`}
    </Badge>
  );
}

export function CreationStats({ character, scores, traitScores = scores, catalog, levels, roundingMode, onChange }: CreationStatsProps) {
  const { budget, spent, starting, earned, groups } = getCreationAllocation(character, levels, roundingMode);
  const athletics = scores.athletics;

  return (
    <Stack gap="lg">
      <section aria-labelledby="creation-attributes-title">
        <Group justify="space-between" mb="xs" gap="xs">
          <Title id="creation-attributes-title" order={3} size="h4">Характеристики</Title>
          <Remaining spent={spent} budget={budget} />
        </Group>
        {character.level > 2 && (
          <Group gap="xs" mb="sm">
            <Badge variant="light">Базовые: {Math.min(spent, starting)} / {starting}</Badge>
            <Badge variant="light" color={spent > starting + earned ? "red" : "teal"}>
              За уровни: {Math.max(0, spent - starting)} / {earned}
            </Badge>
          </Group>
        )}
        <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
          {attributeDefinitions.map(({ key, label }) => {
            const value = character.attributes[key];
            return (
              <PointInput
                key={key}
                label={label}
                value={value}
                effectiveValue={scores[key].value}
                min={attributeMin}
                max={remainingMax(value, attributeMax, spent, budget)}
                onChange={(amount) => onChange(setBaseAttribute(character, key, amount))}
              />
            );
          })}
        </SimpleGrid>
      </section>

      <section aria-labelledby="creation-skills-title">
        <Title id="creation-skills-title" order={3} size="h4" mb="xs">Навыки</Title>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <Paper withBorder p="sm" className="sheet-panel">
            <Title order={4} size="h5" mb="xs">Сила</Title>
            <Text size="sm" aria-live="polite">Атлетика: <strong>{athletics.value}</strong></Text>
            <Text size="xs" c="dimmed">Рассчитывается от силы с учётом модификаторов.</Text>
          </Paper>
          {groups.map(({ attribute, fields, budget, spent }) => {
            const label = attributeDefinitions.find(({ key }) => key === attribute)?.label;
            return (
              <Paper key={attribute} withBorder p="sm" className="sheet-panel">
                <Group justify="space-between" gap="xs" mb="xs">
                  <Title order={4} size="h5">{label}</Title>
                  <Remaining spent={spent} budget={budget} />
                </Group>
                <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
                  {fields.map(({ key, label }) => {
                    const value = character.skills[key];
                    return (
                      <PointInput
                        key={key}
                        label={label}
                        value={value}
                        effectiveValue={scores[key].value}
                        min={skillMin}
                        max={remainingMax(value, skillMax, spent, budget)}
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

      <TraitCards character={character} scores={traitScores} catalog={catalog}
        choices={getCreationTraitChoices(levels, character.level)} onChange={(traitIds) => onChange({ traitIds })} />
    </Stack>
  );
}
