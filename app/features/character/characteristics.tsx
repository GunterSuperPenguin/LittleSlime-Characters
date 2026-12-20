import { Group, NumberInput, Paper, Progress, SimpleGrid, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import { findConfigIdentity, type CharacterScores, type ConfigIdentity } from "../../config/config";
import { calculationPrecision, defaultRoundingMode, divide, multiply, type RoundingMode } from "../../utils/math";
import {
  attributeMax,
  attributeMin,
  attributeDefinitions,
  coinDenominations,
  maxWalletCoins,
  setBaseAttribute,
  skillGroups,
  skillMax,
  skillMin,
  calculateWalletWeight,
  countWalletCoins,
  formatRollModifier,
  type Character,
  type Wallet,
} from "../../models/character";
import { IdentityField } from "./identity-field";
import { ScoreTooltip } from "../../components/score-tooltip";
import "../../styles/sheet.css";

type CharacterProps = {
  character: Character;
  onChange: (character: Character) => void;
  onEdit: (character: Character) => void;
  editing: boolean;
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
  scores: CharacterScores;
  roundingMode: RoundingMode;
};

type IntegerInputProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  compact?: boolean;
  strict?: boolean;
};

function IntegerInput({ label, value, min, max, onChange, compact, strict }: IntegerInputProps) {
  const [draft, setDraft] = useState<number | string | null>(null);

  return (
    <NumberInput
      aria-label={label}
      label={compact ? undefined : label}
      value={draft ?? value}
      min={min}
      max={max}
      clampBehavior={strict ? "strict" : "none"}
      isAllowed={({ floatValue }) => floatValue === undefined || floatValue <= max}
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
    ? divide(character.health, maxHealth, defaultRoundingMode, calculationPrecision)
    : Number(character.health > 0);
  const healthPercent = Math.max(0, Math.min(100, multiply(healthFraction, 100, roundingMode, 2)));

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

const walletNumberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export function CharacterWallet({ wallet, onChange, titleId = "wallet-title" }: {
  wallet: Wallet;
  onChange: (wallet: Wallet) => void;
  titleId?: string;
}) {
  const coinCount = countWalletCoins(wallet);
  return (
    <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby={titleId}>
      <Title className="sheet-title" order={2} id={titleId} mb="sm">Кошелёк</Title>
      <Stack gap="sm">
        <SimpleGrid type="container" cols={{ base: 1, "14rem": 2 }} spacing="sm">
          {coinDenominations.map(({ key, label }) => (
            <IntegerInput
              key={key}
              label={label}
              min={0}
              max={maxWalletCoins - coinCount + wallet[key]}
              strict
              value={wallet[key]}
              onChange={(amount) => onChange({ ...wallet, [key]: amount })}
            />
          ))}
        </SimpleGrid>
        <Group gap="xs" justify="space-between">
          <Text className="sheet-muted" size="sm">Монеты: {walletNumberFormat.format(coinCount)} / {walletNumberFormat.format(maxWalletCoins)}</Text>
          <Text className="sheet-muted" size="sm">Вес монет: {walletNumberFormat.format(calculateWalletWeight(wallet))}</Text>
        </Group>
      </Stack>
    </Paper>
  );
}

export function Characteristics({ character, onChange, onEdit, editing, classes, races, scores, roundingMode }: CharacterProps) {
  const wallet = character.wallet;
  return (
    <Stack gap="xl">
      <SimpleGrid type="container" cols={{ base: 1, "33rem": 2 }} spacing="lg">
        <Paper component="section" className="sheet-panel" withBorder p="md" aria-labelledby="sheet-details-title">
          <Title className="sheet-title" order={2} id="sheet-details-title" mb="sm">
            Данные персонажа
          </Title>
          {editing ? <SimpleGrid type="container" cols={{ base: 1, "14rem": 2 }} spacing="sm">
            <TextInput
              label="Имя"
              value={character.name}
              maxLength={100}
              onChange={(event) => onEdit({ ...character, name: event.currentTarget.value })}
            />
            <IdentityField
              label="Раса"
              value={character.ancestry}
              identities={races}
              onChange={(ancestry) => onEdit({ ...character, ancestry })}
            />
            <IdentityField
              label="Класс"
              value={character.characterClass}
              identities={classes}
              onChange={(characterClass) => {
                const previousClass = findConfigIdentity(classes, character.characterClass);
                const nextClass = findConfigIdentity(classes, characterClass);
                const classDevelopment = previousClass && previousClass.id === nextClass?.id ? character.classDevelopment : [];
                onEdit({ ...character, characterClass, classDevelopment });
              }}
            />
          </SimpleGrid> : <SimpleGrid component="dl" cols={2} m={0} spacing="xs">
            {[
              ["Имя", character.name],
              ["Уровень", String(character.level)],
              ["Раса", character.ancestry],
              ["Класс", character.characterClass],
            ].map(([label, value]) => (
              <div key={label}>
                <Text component="dt" size="sm" c="dimmed">{label}</Text>
                <Text component="dd" m={0}>{value || "—"}</Text>
              </div>
            ))}
          </SimpleGrid>}
        </Paper>
        <CharacterWallet wallet={wallet} onChange={(wallet) => onChange({ ...character, wallet })} />
      </SimpleGrid>

      <section aria-labelledby="sheet-attributes-title">
        <Title className="sheet-title" order={2} id="sheet-attributes-title" mb="sm">
          Характеристики
        </Title>
        <SimpleGrid type="container" cols={{ base: 2, "25rem": 3, "50rem": 6 }} spacing="sm">
          {attributeDefinitions.map(({ key, label }) => {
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
                      {editing ? <IntegerInput
                        label={`${label} — базовое значение`}
                        value={score.base}
                        min={attributeMin}
                        max={attributeMax}
                        onChange={(value) => onEdit({ ...character, ...setBaseAttribute(character, key, value) })}
                        compact
                      /> : <Text fw={700} lh={1.1}>{score.base}</Text>}
                      <Text size="xs" className="sheet-muted">База</Text>
                    </div>
                    <div className="sheet-score-roll">
                      <Text fw={700} lh={1.1}>{formatRollModifier(score.value, roundingMode, score.rollBonus, score.rollOverride)}</Text>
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
          {skillGroups.map(({ attribute, skills }) => {
            const label = attributeDefinitions.find(({ key }) => key === attribute)?.label;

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
                              {editing && key !== "athletics" ? <IntegerInput
                                label={`${label} — базовое значение`}
                                value={score.base}
                                min={skillMin}
                                max={skillMax}
                                onChange={(value) => onEdit({ ...character, skills: { ...character.skills, [key]: value } })}
                                compact
                              /> : score.base}
                              {score.base !== score.value && <Text size="xs" c="violet.3">Итого: {score.value}</Text>}
                            </Table.Td>
                            <Table.Td className="sheet-roll-cell">
                              {formatRollModifier(score.value, roundingMode, score.rollBonus, score.rollOverride)}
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
