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
import type { ConfigIdentity } from "../config";
import { CALCULATION_PRECISION, DEFAULT_ROUNDING_MODE, Divide, Multiply, type RoundingMode } from "../math";
import {
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  COMBAT_FIELDS,
  SKILL_GROUPS,
  SKILL_MAX,
  SKILL_MIN,
  formatRollModifier,
  type Character,
} from "../model";
import { IdentityField } from "./IdentityField";
import "./sheet.css";

type CharacterProps = {
  character: Character;
  onChange: (character: Character) => void;
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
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
          label="Current HP"
          min={Number.MIN_SAFE_INTEGER}
          max={Number.MAX_SAFE_INTEGER}
          value={character.health}
          onChange={(health) => onChange({ ...character, health })}
        />
        <TextInput label="Maximum HP" value={String(maxHealth)} readOnly />
      </SimpleGrid>
      <Progress aria-label="Health remaining" size="md" value={healthPercent} color={healthPercent <= 25 ? "red.5" : "teal.4"} />
      <Text className="sheet-muted" size="sm">{character.health} of {maxHealth} HP</Text>
      {status && <Text role="status" c="red.4" size="sm">{status}</Text>}
    </Stack>
  );
}

export function Characteristics({ character, onChange, classes, races, roundingMode }: CharacterProps) {
  return (
    <Stack gap="xl">
      <section aria-labelledby="sheet-attributes-title">
        <Title className="sheet-title" order={2} id="sheet-attributes-title" mb="sm">
          Ability scores
        </Title>
        <SimpleGrid type="container" cols={{ base: 2, "21rem": 3, "48rem": 6 }} spacing="sm">
          {ATTRIBUTES.map(({ key, label }) => (
            <Paper className="sheet-panel sheet-score" withBorder p="sm" key={key}>
              <Text className="sheet-score-label" size="sm" fw={600}>
                {label}
              </Text>
              <Group className="sheet-score-values" justify="space-between" align="end" gap="xs" wrap="nowrap">
                <IntegerInput
                  label={`${label} score`}
                  value={character.attributes[key]}
                  min={ATTRIBUTE_MIN}
                  max={ATTRIBUTE_MAX}
                  onChange={(value) => onChange({ ...character, attributes: { ...character.attributes, [key]: value } })}
                  compact
                />
                <div className="sheet-score-roll">
                  <Text fw={700} lh={1.1}>{formatRollModifier(character.attributes[key], roundingMode)}</Text>
                  <Text size="xs" className="sheet-muted">Roll</Text>
                </div>
              </Group>
            </Paper>
          ))}
        </SimpleGrid>
      </section>

      <SimpleGrid type="container" cols={{ base: 1, "33rem": 2 }} spacing="lg">
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="sheet-details-title">
          <Title className="sheet-title" order={2} id="sheet-details-title" mb="sm">
            Character details
          </Title>
          <SimpleGrid type="container" cols={{ base: 1, "14rem": 2 }} spacing="sm">
            <TextInput
              label="Name"
              value={character.name}
              maxLength={100}
              onChange={(event) => onChange({ ...character, name: event.currentTarget.value })}
            />
            <IntegerInput
              label="Level"
              min={1}
              max={999}
              value={character.level}
              onChange={(level) => onChange({ ...character, level })}
            />
            <IdentityField
              label="Race"
              value={character.ancestry}
              identities={races}
              onChange={(ancestry) => onChange({ ...character, ancestry })}
            />
            <IdentityField
              label="Class"
              value={character.characterClass}
              identities={classes}
              onChange={(characterClass) => onChange({ ...character, characterClass })}
            />
          </SimpleGrid>
        </Paper>
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="combat-details-title">
          <Title className="sheet-title" order={2} id="combat-details-title" mb="sm">Combat stats</Title>
          <SimpleGrid type="container" cols={{ base: 1, "14rem": 2 }} spacing="sm">
            {COMBAT_FIELDS.map(({ key, label }) => (
              <NumberInput key={key} label={label} value={character[key] ?? ""} allowDecimal={false}
                allowNegative={key === "attack"} max={Number.MAX_SAFE_INTEGER}
                onChange={(value) => {
                  if (value === "" || (typeof value === "number" && Number.isSafeInteger(value) && (key === "attack" || value >= 0))) {
                    onChange({ ...character, [key]: value === "" ? null : value });
                  }
                }}
              />
            ))}
          </SimpleGrid>
        </Paper>
      </SimpleGrid>

      <section aria-labelledby="sheet-skills-title">
        <Title className="sheet-title" order={2} id="sheet-skills-title" mb="sm">Skills</Title>
        <SimpleGrid type="container" className="sheet-skill-groups" cols={{ base: 1, "35rem": 2, "52rem": 3 }} spacing="lg">
          {SKILL_GROUPS.map(({ attribute, skills }) => {
            const label = ATTRIBUTES.find(({ key }) => key === attribute)?.label;

            return (
              <Paper className="sheet-panel" withBorder key={attribute}>
                <Title className="sheet-skill-title" order={3} p="sm">{label}</Title>
                <Table aria-label={`${label} skills`} verticalSpacing={5} horizontalSpacing="sm">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th scope="col">Skill</Table.Th>
                      <Table.Th scope="col">Score</Table.Th>
                      <Table.Th scope="col" className="sheet-roll-cell">Roll</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {skills.map(({ key, label }) => (
                      <Table.Tr key={key}>
                        <Table.Th scope="row" fw={400}>{label}</Table.Th>
                        <Table.Td>
                          <IntegerInput
                            label={`${label} score`}
                            value={character.skills[key]}
                            min={SKILL_MIN}
                            max={SKILL_MAX}
                            onChange={(value) => onChange({ ...character, skills: { ...character.skills, [key]: value } })}
                            compact
                          />
                        </Table.Td>
                        <Table.Td className="sheet-roll-cell">{formatRollModifier(character.skills[key], roundingMode)}</Table.Td>
                      </Table.Tr>
                    ))}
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
