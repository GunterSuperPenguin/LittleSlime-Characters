import {
  Group,
  NumberInput,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { CharacterScores, ConfigIdentity } from "../config";
import { CALCULATION_PRECISION, DEFAULT_ROUNDING_MODE, Divide, Multiply, type RoundingMode } from "../math";
import {
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  EDITABLE_COMBAT_FIELDS,
  SKILL_GROUPS,
  SKILL_MAX,
  SKILL_MIN,
  formatRollModifier,
  type Character,
} from "../model";
import { IdentityField } from "./IdentityField";
import { ScoreTooltip } from "./ScoreTooltip";
import "./sheet.css";

type CharacterProps = {
  character: Character;
  onChange: (character: Character) => void;
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
  scores: CharacterScores;
  configuredCombat: readonly { label: string; value: string }[];
  roundingMode: RoundingMode;
};

type IntegerInputProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  compact?: boolean;
};

function IntegerInput({ label, value, min, max, onChange, compact }: IntegerInputProps) {
  const [draft, setDraft] = useState<number | string | null>(null);

  return (
    <NumberInput
      aria-label={label}
      label={compact ? undefined : label}
      value={draft ?? value}
      min={min}
      max={max}
      clampBehavior="none"
      allowNegative={min < 0}
      allowDecimal={false}
      allowLeadingZeros={false}
      size={compact ? "xs" : "sm"}
      className={compact ? "sheet-number-compact" : undefined}
      onChange={(nextValue) => {
        setDraft(nextValue);
        if (typeof nextValue === "number" && nextValue >= min && nextValue <= max) {
          onChange(nextValue);
        }
      }}
      onBlur={() => {
        if (typeof draft === "number") {
          const nextValue = Math.min(Math.max(draft, min), max);
          if (nextValue !== value) onChange(nextValue);
        }
        setDraft(null);
      }}
    />
  );
}

export function CharacterHealth({ character, onChange, maxHealth, roundingMode, status }: {
  character: Character;
  onChange: (character: Character) => void;
  maxHealth: number;
  roundingMode: RoundingMode;
  status: string | null;
}) {
  const healthFraction = maxHealth > 0
    ? Divide(character.health, maxHealth, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION)
    : Number(character.health > 0);
  const healthPercent = Math.max(0, Math.min(100, Multiply(healthFraction, 100, roundingMode, 2)));

  return (
    <Stack gap="md">
      <SimpleGrid cols={2} spacing="sm">
        <IntegerInput
          label="Текущие ХП"
          min={Number.MIN_SAFE_INTEGER}
          max={Number.MAX_SAFE_INTEGER}
          value={character.health}
          onChange={(health) => onChange({ ...character, health })}
        />
        <TextInput label="Максимум ХП" value={String(maxHealth)} readOnly />
      </SimpleGrid>
      <Progress aria-label="Оставшееся здоровье" size="md" value={healthPercent} color={healthPercent <= 25 ? "red.5" : "teal.4"} />
      <Text className="sheet-muted" size="sm">{character.health} из {maxHealth} ХП</Text>
      {status && <Text role="status" c="red.4" size="sm">{status}</Text>}
    </Stack>
  );
}

export function Characteristics({ character, onChange, classes, races, scores, configuredCombat, roundingMode }: CharacterProps) {
  return (
    <Stack gap="xl">
      <SimpleGrid type="container" cols={{ base: 1, "33rem": 2 }} spacing="lg">
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="sheet-details-title">
          <Title className="sheet-title" order={2} id="sheet-details-title" mb="sm">
            Данные персонажа
          </Title>
          <SimpleGrid type="container" cols={{ base: 1, "14rem": 2 }} spacing="sm">
            <TextInput
              label="Имя"
              value={character.name}
              maxLength={100}
              onChange={(event) => onChange({ ...character, name: event.currentTarget.value })}
            />
            <IntegerInput
              label="Уровень"
              min={1}
              max={999}
              value={character.level}
              onChange={(level) => onChange({ ...character, level })}
            />
            <IdentityField
              label="Раса"
              value={character.ancestry}
              identities={races}
              onChange={(ancestry) => onChange({ ...character, ancestry })}
            />
            <IdentityField
              label="Класс"
              value={character.characterClass}
              identities={classes}
              onChange={(characterClass) => onChange({ ...character, characterClass })}
            />
          </SimpleGrid>
        </Paper>
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="combat-details-title">
          <Title className="sheet-title" order={2} id="combat-details-title" mb="sm">Боевые параметры</Title>
          <SimpleGrid type="container" cols={{ base: 1, "14rem": 2 }} spacing="sm">
            {configuredCombat.map(({ label, value }) => (
              <TextInput key={label} label={label} value={value} readOnly />
            ))}
            {EDITABLE_COMBAT_FIELDS.map(({ key, label }) => (
              <NumberInput key={key} label={label} value={character[key] ?? ""} allowDecimal={false}
                allowNegative={false} max={Number.MAX_SAFE_INTEGER}
                onChange={(value) => {
                  if (value === "" || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) {
                    onChange({ ...character, [key]: value === "" ? null : value });
                  }
                }}
              />
            ))}
          </SimpleGrid>
        </Paper>
      </SimpleGrid>

      <section aria-labelledby="sheet-attributes-title">
        <Title className="sheet-title" order={2} id="sheet-attributes-title" mb="sm">
          Характеристики
        </Title>
        <SimpleGrid type="container" cols={{ base: 2, "25rem": 3, "50rem": 6 }} spacing="sm">
          {ATTRIBUTES.map(({ key, label }) => {
            const score = scores[key];
            return (
              <ScoreTooltip key={key} score={score} roundingMode={roundingMode}>
                <Paper className="sheet-panel sheet-score" withBorder p="sm">
                  <Text className="sheet-score-label" size="sm" fw={600}>
                    <span className={score.sources.length ? "score-modifier-label" : undefined}>{label}</span>
                  </Text>
                  {score.base !== score.value && <Text size="xs" c="violet.3">Итого: {score.value}</Text>}
                  <Group className="sheet-score-values" justify="space-between" align="end" gap="xs" wrap="nowrap">
                    <div>
                      <IntegerInput
                        label={`${label} — базовое значение`}
                        value={score.base}
                        min={ATTRIBUTE_MIN}
                        max={ATTRIBUTE_MAX}
                        onChange={(value) => onChange({ ...character, attributes: { ...character.attributes, [key]: value } })}
                        compact
                      />
                      <Text size="xs" className="sheet-muted">База</Text>
                    </div>
                    <div className="sheet-score-roll">
                      <Text fw={700} lh={1.1}>{formatRollModifier(score.value, roundingMode, score.rollBonus)}</Text>
                      <Text size="xs" className="sheet-muted">Ролл</Text>
                    </div>
                  </Group>
                </Paper>
              </ScoreTooltip>
            );
          })}
        </SimpleGrid>
      </section>

      <section aria-labelledby="sheet-skills-title">
        <Title className="sheet-title" order={2} id="sheet-skills-title" mb="sm">Навыки</Title>
        <SimpleGrid type="container" className="sheet-skill-groups" cols={{ base: 1, "35rem": 2, "52rem": 3 }} spacing="lg">
          {SKILL_GROUPS.map(({ attribute, skills }) => {
            const label = ATTRIBUTES.find(({ key }) => key === attribute)?.label;

            return (
              <Paper className="sheet-panel" withBorder key={attribute}>
                <Title className="sheet-skill-title" order={3} p="sm">{label}</Title>
                <Table aria-label={`Навыки — ${label}`} verticalSpacing={5} horizontalSpacing="sm">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th scope="col">Навык</Table.Th>
                      <Table.Th scope="col">База / итог</Table.Th>
                      <Table.Th scope="col" className="sheet-roll-cell">Ролл</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {skills.map(({ key, label }) => {
                      const score = scores[key];
                      return (
                        <ScoreTooltip key={key} score={score} roundingMode={roundingMode}>
                          <Table.Tr>
                            <Table.Th scope="row" fw={400}>
                              <span className={score.sources.length ? "score-modifier-label" : undefined}>{label}</span>
                            </Table.Th>
                            <Table.Td>
                              <IntegerInput
                                label={`${label} — базовое значение`}
                                value={score.base}
                                min={SKILL_MIN}
                                max={SKILL_MAX}
                                onChange={(value) => onChange({ ...character, skills: { ...character.skills, [key]: value } })}
                                compact
                              />
                              {score.base !== score.value && <Text size="xs" c="violet.3">Итого: {score.value}</Text>}
                            </Table.Td>
                            <Table.Td className="sheet-roll-cell">
                              {formatRollModifier(score.value, roundingMode, score.rollBonus)}
                            </Table.Td>
                          </Table.Tr>
                        </ScoreTooltip>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Paper>
            );
          })}
        </SimpleGrid>
      </section>
    </Stack>
  );
}
