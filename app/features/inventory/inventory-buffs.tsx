import { Button, Group, NativeSelect, NumberInput, Paper, Select, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { itemBuffStatLabels } from "./item-buffs";
import { maxItemBuffs, type ItemBuff, type ItemBuffDefinition } from "../../models/item-buff";

export type ItemBuffDraft = Omit<ItemBuff, "value"> & { rowId: string; value?: number | string };

const operationLabels = {
  add: "Прибавить",
  multiply: "Умножить",
  set: "Установить",
  disadvantage: "Помеха",
} satisfies Record<ItemBuff["operation"], string>;

const conditionLabels: Record<string, string> = {
  blocked_last_turn: "Успешный блок на прошлом ходу",
  successful_block_previous_action: "Успешный блок на предыдущем действии",
  distance_sticks: "Расстояние в палках",
  visor_raised: "Забрало поднято",
};

const conditionOperators: Record<string, string> = {
  eq: "=", ne: "≠", neq: "≠", gt: ">", gte: "≥", lt: "<", lte: "≤",
};

const numberFormat = new Intl.NumberFormat("ru-RU", { maximumSignificantDigits: 15 });

function statLabel(stat: string) {
  return itemBuffStatLabels[stat] ?? stat;
}

function formatCondition({ stat, operator, value }: NonNullable<ItemBuff["conditions"]>[number]) {
  const label = conditionLabels[stat] ?? statLabel(stat);
  const target = typeof value === "boolean" ? (value ? "да" : "нет") : typeof value === "number" ? numberFormat.format(value) : String(value);
  return `${label} ${conditionOperators[operator] ?? operator} ${target}`;
}

export function createItemBuffDraft(buff: ItemBuff): ItemBuffDraft {
  return { ...buff, rowId: crypto.randomUUID() };
}

export function readDraftBuffs(drafts: readonly ItemBuffDraft[], definitions: readonly ItemBuffDefinition[]): ItemBuff[] | string {
  const buffs: ItemBuff[] = [];
  for (const { rowId: _rowId, value, ...draft } of drafts) {
    const definition = definitions.find(({ slug }) => slug === draft.tag);
    const stats = draft.statChoices?.length ? draft.statChoices : definition?.allowedStats;
    const name = definition?.name ?? draft.tag;
    if (stats?.length && !draft.stat) {
      // Template choice buffs remain pending until the player selects a stat.
      if (!draft.statChoices?.length) return `Выберите характеристику для бонуса «${name}».`;
    } else if (stats?.length && draft.stat && !stats.includes(draft.stat)) {
      return `Проверьте характеристику для бонуса «${name}».`;
    }
    if (draft.operation === "disadvantage") {
      buffs.push(draft);
      continue;
    }
    const amount = typeof value === "string" && value.trim() !== "" ? Number(value.replace(",", ".")) : value;
    if (typeof amount !== "number" || !Number.isFinite(amount)) return `Введите число для бонуса «${name}».`;
    buffs.push({ ...draft, value: amount });
  }
  return buffs;
}

export function InventoryBuffEditor({ definitions, buffs, onChange }: {
  definitions: readonly ItemBuffDefinition[];
  buffs: readonly ItemBuffDraft[];
  onChange: (buffs: ItemBuffDraft[]) => void;
}) {
  if (definitions.length === 0 && buffs.length === 0) return null;

  function updateBuff(index: number, changes: Partial<ItemBuffDraft>) {
    onChange(buffs.map((buff, position) => position === index ? { ...buff, ...changes } : buff));
  }

  function addBuff(tag: string | null) {
    const definition = definitions.find(({ slug }) => slug === tag);
    const operation = definition?.operations[0];
    if (!definition || !operation) return;
    onChange([...buffs, createItemBuffDraft({ tag: definition.slug, operation, value: operation === "disadvantage" ? undefined : 1 })]);
  }

  return (
    <Stack component="section" aria-labelledby="inventory-buff-editor-title" gap="xs">
      <Title order={3} id="inventory-buff-editor-title" size="h5">Бонусы предмета</Title>
      {buffs.map((buff, index) => {
        const definition = definitions.find(({ slug }) => slug === buff.tag);
        const operations = [...new Set([...(definition?.operations ?? []), buff.operation])];
        const stats = buff.statChoices?.length ? buff.statChoices : definition?.allowedStats;
        const name = definition?.name ?? buff.tag;
        return (
          <Paper key={buff.rowId} withBorder p="sm">
            <Stack gap="xs">
              <Group justify="space-between" gap="xs">
                <Text fw={600} size="sm">{name}</Text>
                <Button
                  type="button"
                  variant="subtle"
                  color="red"
                  size="compact-sm"
                  aria-label={`Удалить бонус «${name}»`}
                  onClick={() => onChange(buffs.filter((_, position) => position !== index))}
                >Удалить</Button>
              </Group>
              <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="xs">
                <NativeSelect
                  label="Операция"
                  data={operations.map((operation) => ({ value: operation, label: operationLabels[operation] }))}
                  value={buff.operation}
                  onChange={(event) => {
                    const operation = operations.find((choice) => choice === event.currentTarget.value);
                    if (operation) updateBuff(index, { operation, value: operation === "disadvantage" ? undefined : buff.value ?? 1 });
                  }}
                />
                {stats?.length ? (
                  <NativeSelect
                    label="Характеристика"
                    data={[
                      { value: "", label: "Выберите характеристику" },
                      ...stats.map((stat) => ({ value: stat, label: statLabel(stat) })),
                    ]}
                    value={buff.stat ?? ""}
                    onChange={(event) => updateBuff(index, { stat: event.currentTarget.value || undefined })}
                  />
                ) : null}
                {buff.operation !== "disadvantage" && (
                  <NumberInput
                    label="Значение"
                    value={buff.value ?? ""}
                    decimalSeparator=","
                    allowedDecimalSeparators={[",", "."]}
                    onChange={(value) => updateBuff(index, { value })}
                  />
                )}
              </SimpleGrid>
              {!!buff.conditions?.length && <Text size="xs" c="dimmed">{buff.conditions.map(formatCondition).join(" · ")}</Text>}
            </Stack>
          </Paper>
        );
      })}
      {definitions.length > 0 && buffs.length < maxItemBuffs && (
        <Select
          label="Добавить бонус"
          placeholder="Выберите бонус"
          searchable
          value={null}
          data={definitions.map(({ slug, name }) => ({ value: slug, label: name }))}
          onChange={addBuff}
          nothingFoundMessage="Бонусы не найдены"
        />
      )}
    </Stack>
  );
}

export function InventoryBuffList({ buffs, definitions, title = "Бонусы предмета" }: {
  buffs: readonly ItemBuff[];
  definitions: readonly ItemBuffDefinition[];
  title?: string;
}) {
  if (buffs.length === 0) return null;
  return (
    <section>
      <Title order={3} size="h5">{title}</Title>
      <ul>
        {buffs.map((buff, index) => {
          const name = definitions.find(({ slug }) => slug === buff.tag)?.name ?? buff.tag;
          const stat = buff.stat ? statLabel(buff.stat) : buff.statChoices?.length ? "выберите характеристику" : "";
          const number = buff.value === undefined ? "" : numberFormat.format(buff.value);
          const effect = buff.operation === "add" ? `${(buff.value ?? 0) > 0 ? "+" : ""}${number}`
            : buff.operation === "multiply" ? `×${number}`
              : buff.operation === "set" ? `= ${number}` : operationLabels.disadvantage;
          return (
            <li key={`${buff.tag}-${index}`}>
              <Text size="sm">{[name, stat, effect].filter(Boolean).join(" · ")}</Text>
              {!!buff.conditions?.length && <Text size="xs" c="dimmed">{buff.conditions.map(formatCondition).join(" · ")}</Text>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
