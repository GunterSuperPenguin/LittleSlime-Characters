import {
  Badge,
  UnstyledButton,
  Button,
  Checkbox,
  Group,
  Modal,
  NativeSelect,
  NumberInput,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { Package, Plus, Scale, Shield } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Add, CALCULATION_PRECISION, DEFAULT_ROUNDING_MODE, Divide, Multiply, type RoundingMode } from "../math";
import { calculateItemStats } from "../item-stats";
import { ITEM_CATEGORIES, ITEM_QUALITIES, type Character, type InventoryItem } from "../model";
import "./sheet.css";

type InventoryProps = {
  character: Character;
  onChange: (character: Character) => void;
  roundingMode: RoundingMode;
  strength: number;
};

const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

const categoryLabels = new Map([
  ["Gear", "Снаряжение"],
  ["Weapon", "Оружие"],
  ["Armor", "Броня"],
  ["Consumable", "Расходный предмет"],
  ["Treasure", "Сокровище"],
  ["Other", "Прочее"],
]);

const qualityLabels = new Map([
  ["None", "Нет"],
  ["Proto", "Прото"],
  ["Poor", "Плохое"],
  ["Standard", "Стандартное"],
  ["High", "Высокое"],
  ["Magnificent", "Великолепное"],
  ["Masterful", "Мастерское"],
  ["Mythic", "Мифическое"],
]);

const categoryOptions = ITEM_CATEGORIES.map((value) => ({ value, label: categoryLabels.get(value) ?? value }));
const qualityOptions = ITEM_QUALITIES.map((value) => ({ value, label: qualityLabels.get(value) ?? value }));

const combatFields = [
  { key: "slashing", label: "Рубящий урон" },
  { key: "piercing", label: "Колющий урон" },
  { key: "bludgeoning", label: "Дробящий урон" },
  { key: "armorClass", label: "Класс брони" },
  { key: "severity", label: "Тяжесть" },
  { key: "cooldown", label: "Базовая перезарядка" },
] as const;

function newItem(): InventoryItem {
  return {
    id: crypto.randomUUID(),
    name: "",
    category: "Gear",
    quantity: 1,
    weight: 0,
    equipped: false,
    description: "",
    quality: "Standard",
    armorClass: 0,
    slashing: 0,
    piercing: 0,
    bludgeoning: 0,
    severity: 0,
    cooldown: 0,
    axeBlade: false,
  };
}

function readNumber(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" && value.trim() !== "" ? Number(value.replace(",", ".")) : NaN;
}

function ItemEditor({
  item,
  isNew,
  onClose,
  onApply,
  onRemove,
}: {
  item: InventoryItem;
  isNew: boolean;
  onClose: () => void;
  onApply: (item: InventoryItem) => void;
  onRemove: () => void;
}) {
  const [error, setError] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const weight = readNumber(data, "weight");
    const quantity = readNumber(data, "quantity");
    const slashing = readNumber(data, "slashing");
    const piercing = readNumber(data, "piercing");
    const bludgeoning = readNumber(data, "bludgeoning");
    const armorClass = readNumber(data, "armorClass");
    const severity = readNumber(data, "severity");
    const cooldown = readNumber(data, "cooldown");

    if (!name) {
      setError("Введите название предмета.");
      return;
    }
    if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isFinite(weight) || weight < 0 || weight > Number.MAX_SAFE_INTEGER) {
      setError("Укажите количество не меньше 1 и вес не меньше 0.");
      return;
    }
    if ([slashing, piercing, bludgeoning, armorClass, severity, cooldown].some((value) => !Number.isSafeInteger(value) || value < 0)) {
      setError("Укажите целое неотрицательное число для каждого боевого параметра.");
      return;
    }

    onApply({
      ...item,
      name,
      quantity,
      weight,
      slashing,
      piercing,
      bludgeoning,
      armorClass,
      severity,
      cooldown,
      axeBlade: data.has("axeBlade"),
      category: String(data.get("category")),
      quality: String(data.get("quality")),
      equipped: data.has("equipped"),
      description: String(data.get("description") ?? ""),
    });
  }

  return (
    <Modal opened onClose={onClose} title={isNew ? "Добавление предмета" : "Редактирование предмета"} size="lg" centered>
      <form onSubmit={handleSubmit}>
        <Stack gap="md">
          <TextInput name="name" label="Название" defaultValue={item.name} maxLength={100} required data-autofocus />
          <SimpleGrid cols={2} spacing="sm">
            <NativeSelect name="category" label="Категория" data={categoryOptions} defaultValue={item.category} />
            <NativeSelect name="quality" label="Качество" data={qualityOptions} defaultValue={item.quality} />
            <NumberInput name="quantity" label="Количество" defaultValue={item.quantity} min={1} max={Number.MAX_SAFE_INTEGER} allowNegative={false} allowDecimal={false} required />
            <NumberInput
              name="weight"
              label="Вес единицы"
              defaultValue={item.weight}
              min={0}
              max={Number.MAX_SAFE_INTEGER}
              allowNegative={false}
              decimalSeparator=","
              allowedDecimalSeparators={[",", "."]}
              required
            />
          </SimpleGrid>
          <Checkbox name="axeBlade" label="Лезвие топора" defaultChecked={item.axeBlade} />
          <Checkbox name="equipped" label="Экипировано" defaultChecked={item.equipped} />
          <Textarea name="description" label="Описание" defaultValue={item.description} maxLength={4000} autosize minRows={2} maxRows={5} />

          <section aria-labelledby="inventory-combat-title">
            <Title order={3} className="sheet-skill-title" id="inventory-combat-title" mb="xs">Боевые параметры</Title>
            <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
              {combatFields.map(({ key, label }) => (
                <NumberInput key={key} name={key} label={label} defaultValue={item[key]} min={0} max={Number.MAX_SAFE_INTEGER} allowNegative={false} allowDecimal={false} required />
              ))}
            </SimpleGrid>
          </section>

          {error && <Text role="alert" size="sm" c="red.4">{error}</Text>}
          <Group justify="space-between" gap="sm">
            {!isNew && <Button variant="subtle" color="red" onClick={onRemove}>Удалить предмет</Button>}
            <Group ml="auto" gap="xs">
              <Button variant="default" onClick={onClose}>Отмена</Button>
              <Button type="submit">{isNew ? "Добавить предмет" : "Применить изменения"}</Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function Inventory({ character, onChange, roundingMode, strength }: InventoryProps) {
  const [editor, setEditor] = useState<{ item: InventoryItem; isNew: boolean } | null>(null);
  const [descriptionId, setDescriptionId] = useState<string | null>(null);
  const describedItem = character.inventory.find(({ id }) => id === descriptionId);
  const totalWeight = character.inventory.reduce((sum, item) => {
    const itemWeight = Multiply(item.weight, item.quantity, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION);
    return Add(sum, itemWeight, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION);
  }, 0);
  const weight = Add(totalWeight, 0, roundingMode, 3);
  const capacity = Multiply(Math.max(0, strength), 40, roundingMode);
  const quantity = character.inventory.reduce((sum, item) => Add(sum, item.quantity, roundingMode), 0);
  const equipped = character.inventory.filter((item) => item.equipped).length;
  const isOverCapacity = weight > capacity;
  const loadFraction = capacity > 0 ? Divide(weight, capacity, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION) : Number(isOverCapacity);
  const loadPercent = Math.min(Multiply(loadFraction, 100, roundingMode, 2), 100);

  function updateItem(updated: InventoryItem, isNew = false) {
    const inventory = isNew
      ? [...character.inventory, updated]
      : character.inventory.map((item) => item.id === updated.id ? updated : item);
    onChange({ ...character, inventory });
  }

  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="sm">
        <Paper className="sheet-panel inventory-metric" withBorder p="md">
          <Group gap="xs" mb="xs" wrap="nowrap">
            <Scale aria-hidden="true" size={18} />
            <Text size="sm" fw={600}>Вес снаряжения</Text>
          </Group>
          <Text className="inventory-metric-value" fw={700}>
            {numberFormat.format(weight)} <Text span size="sm" className="sheet-muted">/ {numberFormat.format(capacity)}</Text>
          </Text>
          <Progress aria-label="Использование грузоподъёмности" color={isOverCapacity ? "red.5" : "violet.4"} value={loadPercent} size="sm" mt="sm" />
          {isOverCapacity && <Text size="xs" c="red.4" mt={6}>Перегруз</Text>}
        </Paper>
        <Paper className="sheet-panel inventory-metric" withBorder p="md">
          <Group gap="xs" mb="xs" wrap="nowrap">
            <Package aria-hidden="true" size={18} />
            <Text size="sm" fw={600}>Всего предметов</Text>
          </Group>
          <Text className="inventory-metric-value" fw={700}>{numberFormat.format(quantity)}</Text>
        </Paper>
        <Paper className="sheet-panel inventory-metric" withBorder p="md">
          <Group gap="xs" mb="xs" wrap="nowrap">
            <Shield aria-hidden="true" size={18} />
            <Text size="sm" fw={600}>Экипировано</Text>
          </Group>
          <Text className="inventory-metric-value" fw={700}>{numberFormat.format(equipped)}</Text>
        </Paper>
      </SimpleGrid>

      <section aria-labelledby="inventory-items-title">
        <Group justify="space-between" mb="sm">
          <Title className="sheet-title" order={2} id="inventory-items-title">Предметы</Title>
          <Button leftSection={<Plus size={16} aria-hidden="true" />} onClick={() => setEditor({ item: newItem(), isNew: true })}>
            Добавить предмет
          </Button>
        </Group>
        <Paper className="sheet-panel" withBorder>
          {character.inventory.length === 0 ? (
            <Text className="sheet-muted" ta="center" py="xl">У персонажа пока нет предметов.</Text>
          ) : (
            <Table.ScrollContainer minWidth={1600} type="native" pos="relative">
              <Table aria-label="Предметы в инвентаре" className="inventory-table" horizontalSpacing="md" verticalSpacing="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">Предмет</Table.Th>
                    <Table.Th scope="col">Категория</Table.Th>
                    <Table.Th scope="col" className="inventory-cell-number">Количество</Table.Th>
                    <Table.Th scope="col" className="inventory-cell-number">Вес единицы</Table.Th>
                    <Table.Th scope="col" className="inventory-cell-equipped">Экипировано</Table.Th>
                    {[
                      "Лезвие топора",
                      ...combatFields.map(({ label }) => label),
                      "Перезарядка", "Требуемая сила", "Штраф к роллу", "Урон от веса", "Общий урон", "Критический урон (ролл 20)",
                    ].map((label) => (
                      <Table.Th key={label} scope="col">{label}</Table.Th>
                    ))}
                    <Table.Th scope="col"><span className="sheet-visually-hidden">Действия</span></Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {character.inventory.map((item) => {
                    const stats = calculateItemStats(item, strength, roundingMode);
                    return (
                      <Table.Tr key={item.id}>
                        <Table.Th scope="row" className="inventory-cell-item">
                          <UnstyledButton className="inventory-item-name" onClick={() => setDescriptionId(item.id)}>
                            {item.name}
                          </UnstyledButton>
                          <Text className="sheet-muted" size="xs">{qualityLabels.get(item.quality) ?? item.quality}</Text>
                        </Table.Th>
                        <Table.Td><Badge variant="light" size="sm" color="violet.3">{categoryLabels.get(item.category) ?? item.category}</Badge></Table.Td>
                        <Table.Td className="inventory-cell-number">{numberFormat.format(item.quantity)}</Table.Td>
                        <Table.Td className="inventory-cell-number">{numberFormat.format(item.weight)}</Table.Td>
                        <Table.Td className="inventory-cell-equipped">
                          <Checkbox
                            aria-label={`Экипировка предмета «${item.name}»`}
                            checked={item.equipped}
                            onChange={(event) => updateItem({ ...item, equipped: event.currentTarget.checked })}
                          />
                        </Table.Td>
                        <Table.Td>{item.axeBlade ? "Да" : "Нет"}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.slashing)} ({numberFormat.format(item.slashing)} баз.)</Table.Td>
                        <Table.Td>{numberFormat.format(stats.piercing)} ({numberFormat.format(item.piercing)} баз.)</Table.Td>
                        <Table.Td>{numberFormat.format(stats.bludgeoning)} ({numberFormat.format(item.bludgeoning)} баз.)</Table.Td>
                        <Table.Td>{numberFormat.format(item.armorClass)}</Table.Td>
                        <Table.Td>{numberFormat.format(item.severity)}</Table.Td>
                        <Table.Td>{numberFormat.format(item.cooldown)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.cooldown)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.requiredStrength)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.penalty)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.weightDamage)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.damage)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.critical)}</Table.Td>
                        <Table.Td className="inventory-cell-action">
                          <Button variant="subtle" size="compact-sm" aria-label={`Редактировать предмет «${item.name}»`} onClick={() => setEditor({ item, isNew: false })}>Изменить</Button>
                        </Table.Td>
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Paper>
      </section>

      {describedItem && (
        <Modal opened onClose={() => setDescriptionId(null)} title={describedItem.name} centered>
          <Text style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {describedItem.description || "Описание отсутствует."}
          </Text>
        </Modal>
      )}

      {editor && (
        <ItemEditor
          item={editor.item}
          isNew={editor.isNew}
          onClose={() => setEditor(null)}
          onApply={(item) => {
            updateItem(item, editor.isNew);
            setEditor(null);
          }}
          onRemove={() => {
            onChange({ ...character, inventory: character.inventory.filter((item) => item.id !== editor.item.id) });
            setEditor(null);
          }}
        />
      )}
    </Stack>
  );
}
