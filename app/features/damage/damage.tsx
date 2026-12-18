import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { ConfigIdentity } from "../../config/config";
import type { DamageConfig, DamageEffect, StatusEffect } from "./damage-config";
import {
  calculateDamage,
  damageAttributeLabel,
  elementRule,
  findDamageArmor,
  type DamageInput,
} from "./calculate-damage";
import type { Character } from "../../models/character";
import { MarkdownPreview } from "../../components/markdown-preview";
import "./damage.css";

type DamageRow = Omit<DamageInput, "amount"> & {
  key: number;
  amount: number | string;
};

function DamageOutcomes({
  result,
}: {
  result: ReturnType<typeof calculateDamage>;
}) {
  if (!result.outcomes.length) return null;
  return (
    <Stack gap="xs" className="damage-outcomes">
      {result.outcomes.map(({ effect, level, calculation }, index) => (
        <div key={`${effect.id}-${index}`}>
          <Text size="sm" fw={600}>
            {effect.name} · {level ? `Уровень ${level}` : "Не применён"}
          </Text>
          <Text size="sm" c="dimmed">
            {calculation}
          </Text>
          {level > 0 && (
            <MarkdownPreview
              markdown={
                effect.levels.find((tier) => tier.level === level)
                  ?.description ?? ""
              }
            />
          )}
        </div>
      ))}
    </Stack>
  );
}

export function StatusEffectBadges({ effects }: {
  effects: readonly (StatusEffect & { name: string; description: string })[];
}) {
  if (!effects.length) return null;
  return (
    <Group gap="xs" role="list" aria-label="Эффекты состояния" aria-live="polite">
      {effects.map(({ id, name, level, description }) => (
        <Tooltip
          key={id}
          disabled={!description}
          multiline
          maw="min(20rem, 90vw)"
          events={{ hover: true, focus: true, touch: true }}
          label={<MarkdownPreview markdown={description} />}
        >
          <Badge role="listitem" tabIndex={0} variant="light" tt="none">
            {name} · Уровень {level}
          </Badge>
        </Tooltip>
      ))}
    </Group>
  );
}

function defaultEffectLevel(effect: DamageEffect) {
  const tier = effect.levels.find(({ level }) => level > 0) ?? effect.levels[0];
  return tier.level;
}

function StatusTable({
  effects,
  values,
  onChange,
}: {
  effects: DamageEffect[];
  values: readonly StatusEffect[];
  onChange: (effects: StatusEffect[]) => void;
}) {
  const available = effects.filter(({ levels }) => levels.length);
  const unused = available.filter(
    ({ id }) => !values.some((value) => value.id === id)
  );
  function update(originalId: string, next?: StatusEffect) {
    onChange(
      values.flatMap((value) =>
        value.id === originalId ? (next ? [next] : []) : [value]
      )
    );
  }
  return (
    <Paper component="section" withBorder p="md" className="sheet-panel">
      <Stack gap="sm">
        <Title order={2} size="h4">
          Эффекты состояния
        </Title>
        {values.length > 0 ? (
          <Table.ScrollContainer minWidth={410}>
            <Table aria-label="Эффекты состояния" verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Эффект</Table.Th>
                  <Table.Th className="damage-value">Уровень</Table.Th>
                  <Table.Th aria-label="Действия" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {values.map(({ id, level }, index) => {
                  const effect = available.find((entry) => entry.id === id);
                  return (
                    <Table.Tr key={id}>
                      <Table.Td>
                        <Select
                          aria-label={`Эффект ${index + 1}`}
                          data={[
                            { value: id, label: effect?.name ?? id },
                            ...unused.map((entry) => ({
                              value: entry.id,
                              label: entry.name,
                            })),
                          ]}
                          value={id}
                          allowDeselect={false}
                          onChange={(value) => {
                            const choice = unused.find(
                              (entry) => entry.id === value
                            );
                            if (choice)
                              update(id, {
                                id: choice.id,
                                level: defaultEffectLevel(choice),
                              });
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <Select
                          aria-label={`Уровень эффекта ${index + 1}`}
                          data={Array.from(
                            new Set([
                              level,
                              ...(effect?.levels.map((tier) => tier.level) ??
                                []),
                            ])
                          )
                            .sort((a, b) => a - b)
                            .map(String)}
                          value={String(level)}
                          allowDeselect={false}
                          disabled={!effect}
                          onChange={(value) => {
                            if (value) update(id, { id, level: Number(value) });
                          }}
                        />
                      </Table.Td>
                      <Table.Td className="damage-action">
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          aria-label={`Удалить эффект ${index + 1}`}
                          onClick={() => update(id)}
                        >
                          <Trash2 size={16} />
                        </ActionIcon>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        ) : (
          <Text size="sm" c="dimmed">
            {available.length
              ? "Нет действующих эффектов."
              : "В конфигурации нет эффектов."}
          </Text>
        )}
        {unused[0] && (
          <Button
            variant="light"
            leftSection={<Plus size={16} />}
            className="damage-add"
            onClick={() =>
              onChange([
                ...values,
                { id: unused[0].id, level: defaultEffectLevel(unused[0]) },
              ])
            }
          >
            Добавить эффект
          </Button>
        )}
        {values.map(({ id, level }) => {
          const effect = available.find((entry) => entry.id === id);
          const tier = effect?.levels.find((entry) => entry.level === level);
          return (
            <div className="damage-status-description" key={id}>
              <Text fw={600} size="sm">
                {effect?.name ?? id} · Уровень {level}
              </Text>
              {tier ? (
                <>
                  <MarkdownPreview markdown={tier.description} />
                  {effect?.description && (
                    <MarkdownPreview
                      className="damage-effect-rule"
                      markdown={effect.description}
                    />
                  )}
                </>
              ) : (
                <Text size="sm" c="dimmed">
                  В конфигурации нет описания этого уровня.
                </Text>
              )}
            </div>
          );
        })}
      </Stack>
    </Paper>
  );
}

export function Damage({
  config,
  character,
  race,
  rules,
  onChange,
}: {
  config: DamageConfig | null;
  character: Character;
  race?: ConfigIdentity;
  rules: { kd: number; helmetKd: number; mentalCd: number; maxHealth: number };
  onChange: (character: Character) => void;
}) {
  const initialRow = { key: 0, typeId: "", amount: "" };
  const [rows, setRows] = useState<DamageRow[]>([initialRow]);
  const nextRow = useRef(1);
  const [headshot, setHeadshot] = useState(false);
  const [weaponSeverity, setWeaponSeverity] = useState<number | string>("");
  const [painPoint, setPainPoint] = useState(false);
  const [conditions, setConditions] = useState<string[]>([]);
  const [rolls, setRolls] = useState<Record<string, number | string>>({});
  const [last, setLast] = useState<ReturnType<typeof calculateDamage> | null>(
    null
  );
  const effects = character.statusEffects ?? [];
  if (!config) return <Alert>В конфигурации нет правил урона.</Alert>;

  const useHeadshot = !!config.headshot && headshot;
  const armor = findDamageArmor(config, character.inventory, useHeadshot);
  const target = {
    race,
    armor,
    bodyAc: rules.kd,
    headAc: rules.helmetKd,
    mentalAc: rules.mentalCd,
    maxHealth: rules.maxHealth,
    effects,
  };
  const inputs = rows.flatMap(({ typeId, amount, ownElement }) =>
    typeof amount === "number" && typeId ? [{ typeId, amount, ownElement }] : []
  );
  const options = {
    headshot: useHeadshot,
    weaponSeverity: typeof weaponSeverity === "number" ? weaponSeverity : 0,
    painPoint,
    conditions: new Set(conditions),
    rolls: Object.fromEntries(
      Object.entries(rolls).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number"
      )
    ),
  };
  const result = calculateDamage(config, inputs, target, options);
  const displayedResult = result.components.length ? result : last;
  const types = rows.flatMap(({ typeId }) =>
    config.types.filter(({ id }) => id === typeId)
  );
  const resultTypes = [
    ...types,
    ...result.components.map(({ resultType }) => resultType),
  ];
  const showSeverity =
    useHeadshot &&
    resultTypes.some(
      ({ effect }) =>
        effect?.trigger.kind === "max_health_percent" &&
        typeof effect.trigger.levels === "string"
    );
  const showPainPoint = config.effects.some(
    ({ id, trauma }) =>
      trauma?.painPoint &&
      resultTypes.some(({ traumaEffects }) => traumaEffects.includes(id))
  );
  const relevantConditions = new Set(
    resultTypes
      .flatMap((type) =>
        [
          ...type.modifiers,
          ...(type.effect?.modifiers ?? []),
          ...(type.effect?.applicationCheck?.modifiers ?? []),
          ...(type.effect?.accumulationCheck?.modifiers ?? []),
        ].map(({ condition }) => condition)
      )
      .filter((condition) => condition !== "target_race")
  );
  const rollAttributes = new Set([
    ...result.pendingRolls,
    ...Object.keys(rolls).filter((attribute) => rolls[attribute] !== ""),
  ]);
  const nextHealth = character.health - result.total;
  const nextLoss = (character.maxHealthLoss ?? 0) + result.maxHealthLoss;
  const safeToApply =
    Number.isSafeInteger(nextHealth) && Number.isSafeInteger(nextLoss);
  const incompleteRow = rows.some(
    ({ typeId, amount }) =>
      (typeId !== "" || amount !== "") &&
      (!typeId || !Number.isSafeInteger(amount))
  );
  const ready =
    safeToApply &&
    !incompleteRow &&
    result.components.length > 0 &&
    result.pendingRolls.length === 0;
  const damageOptions = config.types.map(({ id, name }) => ({
    value: id,
    label: name,
  }));

  function updateRow(key: number, patch: Partial<DamageRow>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row))
    );
  }

  return (
    <Stack gap="md">
      <Paper component="section" className="sheet-panel" p="md" withBorder>
        <Stack gap="sm">
          <Title order={2} size="h4">
            Входящий урон
          </Title>
          {config.types.length === 0 ? (
            <Text size="sm" c="dimmed">
              В конфигурации нет типов урона.
            </Text>
          ) : (
            <>
              <Group gap="md">
                {config.headshot && (
                  <Checkbox
                    label={config.headshot.label}
                    description={config.headshot.description}
                    checked={headshot}
                    onChange={(event) =>
                      setHeadshot(event.currentTarget.checked)
                    }
                  />
                )}
                <Text size="sm" c="dimmed">
                  {useHeadshot
                    ? `КД головы ${rules.helmetKd}`
                    : `КД тела ${rules.kd}`}{" "}
                  · Ментальное КД {rules.mentalCd}
                  {armor && ` · ${armor.name}`}
                </Text>
              </Group>
              <Table.ScrollContainer minWidth={475}>
                <Table aria-label="Входящий урон" verticalSpacing="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Тип урона</Table.Th>
                      <Table.Th className="damage-value">Величина</Table.Th>
                      <Table.Th aria-label="Действия" />
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {rows.map((row, index) => (
                      <Table.Tr key={row.key}>
                        <Table.Td>
                          <Select
                            aria-label={`Тип урона ${index + 1}`}
                            value={row.typeId || null}
                            data={damageOptions}
                            searchable
                            placeholder="Выберите тип"
                            onChange={(value) =>
                              updateRow(row.key, {
                                typeId: value ?? "",
                                ownElement: false,
                              })
                            }
                          />
                          {elementRule(config, race, row.typeId) && (
                            <Checkbox
                              mt="xs"
                              size="xs"
                              label="Своя стихия"
                              checked={row.ownElement ?? false}
                              onChange={(event) =>
                                updateRow(row.key, {
                                  ownElement: event.currentTarget.checked,
                                })
                              }
                            />
                          )}
                        </Table.Td>
                        <Table.Td>
                          <NumberInput
                            aria-label={`Величина урона ${index + 1}`}
                            value={row.amount}
                            allowNegative={false}
                            allowDecimal={false}
                            min={0}
                            max={Number.MAX_SAFE_INTEGER}
                            clampBehavior="strict"
                            onChange={(amount) =>
                              updateRow(row.key, { amount })
                            }
                          />
                        </Table.Td>
                        <Table.Td className="damage-action">
                          <ActionIcon
                            color="red"
                            variant="subtle"
                            disabled={rows.length === 1}
                            aria-label={`Удалить компонент урона ${index + 1}`}
                            onClick={() =>
                              setRows((current) =>
                                current.filter(({ key }) => key !== row.key)
                              )
                            }
                          >
                            <Trash2 size={16} />
                          </ActionIcon>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              <Button
                variant="light"
                leftSection={<Plus size={16} />}
                className="damage-add"
                onClick={() =>
                  setRows([...rows, { ...initialRow, key: nextRow.current++ }])
                }
              >
                Добавить компонент
              </Button>
              {(relevantConditions.size > 0 || showPainPoint) && (
                <Group gap="md">
                  {Array.from(relevantConditions, (condition) => (
                    <Checkbox
                      key={condition}
                      label={config.conditionLabels[condition] ?? condition}
                      checked={conditions.includes(condition)}
                      onChange={(event) =>
                        setConditions(
                          event.currentTarget.checked
                            ? [...conditions, condition]
                            : conditions.filter((value) => value !== condition)
                        )
                      }
                    />
                  ))}
                  {showPainPoint && (
                    <Checkbox
                      label="Попадание в болевую точку"
                      checked={painPoint}
                      onChange={(event) =>
                        setPainPoint(event.currentTarget.checked)
                      }
                    />
                  )}
                </Group>
              )}
              {(rollAttributes.size > 0 || showSeverity) && (
                <Group align="end" gap="sm" className="damage-checks">
                  {showSeverity && (
                    <NumberInput
                      label="Тяжесть оружия"
                      value={weaponSeverity}
                      min={0}
                      max={Number.MAX_SAFE_INTEGER}
                      allowNegative={false}
                      allowDecimal={false}
                      onChange={setWeaponSeverity}
                    />
                  )}
                  {Array.from(rollAttributes, (attribute) => (
                    <NumberInput
                      key={attribute}
                      label={`Бросок · ${damageAttributeLabel(attribute)}`}
                      value={rolls[attribute] ?? ""}
                      onChange={(roll) =>
                        setRolls({ ...rolls, [attribute]: roll })
                      }
                      allowDecimal={false}
                    />
                  ))}
                </Group>
              )}
              {displayedResult && (
                <Stack gap="xs" className="damage-result" aria-live="polite">
                  <Title order={3} size="h5">
                    {displayedResult === last
                      ? "Последний применённый урон"
                      : "Расчёт урона"}
                  </Title>
                  {displayedResult.components.map(
                    ({ type, resultType, damage, steps }, index) => (
                      <Text key={index} size="sm">
                        <strong>
                          {type.name}
                          {type !== resultType && ` → ${resultType.name}`}
                        </strong>
                        {" · "}
                        {type.maximumHealth
                          ? `−${damage} к максимуму ХП`
                          : `${damage} урона`}
                        {steps.length > 0 && (
                          <span className="damage-steps">
                            {steps.join(" → ")}
                          </span>
                        )}
                      </Text>
                    )
                  )}
                  {displayedResult.extraDamage > 0 && (
                    <Text size="sm">
                      Дополнительный урон · {displayedResult.extraDamage}
                    </Text>
                  )}
                  <Text fw={700}>Итого · {displayedResult.total} урона</Text>
                  {displayedResult.maxHealthLoss > 0 && (
                    <Text fw={700}>
                      Максимум ХП · −{displayedResult.maxHealthLoss}
                    </Text>
                  )}
                  <DamageOutcomes result={displayedResult} />
                </Stack>
              )}
              {!safeToApply && (
                <Alert color="red">
                  Итог выходит за пределы допустимых значений ХП.
                </Alert>
              )}
              <Group>
                <Button
                  disabled={!ready}
                  onClick={() => {
                    onChange({
                      ...character,
                      health: nextHealth,
                      maxHealthLoss: nextLoss,
                      statusEffects: result.effects,
                    });
                    setLast(result);
                    setRows([initialRow]);
                    setRolls({});
                    setPainPoint(false);
                    setWeaponSeverity("");
                  }}
                >
                  Применить урон
                </Button>
                {incompleteRow && (
                  <Text size="sm" c="dimmed">
                    Заполните тип и величину урона.
                  </Text>
                )}
                {result.pendingRolls.length > 0 && (
                  <Text size="sm" c="dimmed">
                    Введите результаты проверок.
                  </Text>
                )}
              </Group>
            </>
          )}
        </Stack>
      </Paper>
      <StatusTable
        effects={config.effects}
        values={effects}
        onChange={(statusEffects) => onChange({ ...character, statusEffects })}
      />
    </Stack>
  );
}

<html>
  <head>
    <title>New Year</title>
  </head>

  <body>
    <b>I'm like snow. Snow is great. Snow - white. New year is so good.</b>
  </body>
</html>;

type IsWorkProps = { string: string };

function isWork({ string }: IsWorkProps) {
  const number1 = 1.0000001;
  const number2 = 0.314516;
  const sum = number1 + number2;
}

export { isWork as IsWork };
