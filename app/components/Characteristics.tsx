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
import {
  ATTRIBUTE_MAX,
  ATTRIBUTE_MIN,
  ATTRIBUTES,
  SKILL_GROUPS,
  SKILL_MAX,
  SKILL_MIN,
  type Character,
} from "../model";
import { IdentityField } from "./IdentityField";
import "./sheet.css";

type CharacterProps = {
  character: Character;
  onChange: (character: Character) => void;
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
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
      allowNegative={false}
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

function rollModifier(score: number) {
  const roll = Math.floor((score - 10) / 2);
  return roll >= 0 ? `+${roll}` : String(roll);
}

export function Characteristics({ character, onChange, classes, races }: CharacterProps) {
  const healthPercent = (character.health / character.maxHealth) * 100;

  return (
    <Stack gap="xl">
      <section aria-labelledby="sheet-attributes-title">
        <Title className="sheet-title" order={2} id="sheet-attributes-title" mb="sm">
          Ability scores
        </Title>
        <SimpleGrid cols={{ base: 2, xs: 3, lg: 6 }} spacing="sm">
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
                  <Text fw={700} lh={1.1}>{rollModifier(character.attributes[key])}</Text>
                  <Text size="xs" className="sheet-muted">Roll</Text>
                </div>
              </Group>
            </Paper>
          ))}
        </SimpleGrid>
      </section>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="sheet-details-title">
          <Title className="sheet-title" order={2} id="sheet-details-title" mb="sm">
            Character details
          </Title>
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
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
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="sheet-health-title">
          <Title className="sheet-title" order={2} id="sheet-health-title" mb="sm">
            Health
          </Title>
          <Stack gap="md">
            <SimpleGrid cols={2} spacing="sm">
              <IntegerInput
                label="Current HP"
                min={0}
                max={character.maxHealth}
                value={character.health}
                onChange={(health) => onChange({ ...character, health })}
              />
              <IntegerInput
                label="Maximum HP"
                min={1}
                max={Number.MAX_SAFE_INTEGER}
                value={character.maxHealth}
                onChange={(maxHealth) => onChange({ ...character, maxHealth, health: Math.min(character.health, maxHealth) })}
              />
            </SimpleGrid>
            <Progress aria-label="Health remaining" size="md" value={healthPercent} color={healthPercent <= 25 ? "red.5" : "teal.4"} />
            <Text className="sheet-muted" size="sm">{character.health} of {character.maxHealth} HP</Text>
          </Stack>
        </Paper>
      </SimpleGrid>

      <section aria-labelledby="sheet-skills-title">
        <Title className="sheet-title" order={2} id="sheet-skills-title" mb="sm">Skills</Title>
        <SimpleGrid className="sheet-skill-groups" cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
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
                        <Table.Td className="sheet-roll-cell">{rollModifier(character.skills[key])}</Table.Td>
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
