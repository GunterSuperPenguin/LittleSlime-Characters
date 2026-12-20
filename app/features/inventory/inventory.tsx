import {
  ActionIcon,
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
  TextInput,
  Title,
} from "@mantine/core";
import { Copy, Package, Pencil, Plus, Scale, Shield, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  add,
  calculationPrecision,
  defaultRoundingMode,
  divide,
  multiply,
  type RoundingMode,
} from "../../utils/math";
import { copyEntryLabel } from "../../utils/entry-copy";
import { getArmorTypeBuffs, getItemBuffs } from "./item-buffs";
import { calculateItemStats } from "./item-stats";
import {
  createInventoryItem,
  getInventoryCategory,
  getInventoryFieldValue,
  inventoryCategoryId,
  setInventoryFieldValue,
  type InventoryConfig,
  type InventoryTemplate,
} from "./inventory-config";
import type { InventoryField, InventoryFieldKey, InventoryFieldValue, InventoryItem } from "../../models/inventory";
import { calculateWalletWeight, type Character } from "../../models/character";
import { createItemBuffDraft, InventoryBuffEditor, InventoryBuffList, readDraftBuffs } from "./inventory-buffs";
import { characterEquipment } from "./equipment";
import { PaperDoll } from "./paper-doll";
import { ItemTemplatePicker } from "./item-template-picker";
import { MarkdownEditor } from "../../components/markdown-editor";
import { MarkdownPreview } from "../../components/markdown-preview";
import "../../styles/sheet.css";

type InventoryProps = {
  character: Character;
  config: InventoryConfig;
  editing: boolean;
  carryCapacity: number;
  onChange: (character: Character) => void;
  roundingMode: RoundingMode;
  strength: number;
};

const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

const combatFields = ["slashing", "piercing", "bludgeoning", "armorClass", "severity", "cooldown"] as const;

function readFieldNumber(value: InventoryFieldValue, field: Extract<InventoryField, { type: "number" }>) {
  const number = typeof value === "string" && value.trim() ? Number(value.replace(",", ".")) : value;
  if (typeof number !== "number" || !Number.isFinite(number) || number < field.min || number > field.max
    || (!field.allowDecimal && !Number.isSafeInteger(number))) return undefined;
  return number;
}

export function ItemEditor({
  item,
  config,
  isNew,
  onClose,
  onApply,
  onRemove,
  inline = false,
}: {
  item: InventoryItem;
  config: InventoryConfig;
  isNew: boolean;
  onClose: () => void;
  onApply: (item: InventoryItem) => void;
  onRemove: () => void;
  inline?: boolean;
}) {
  const [hasDraft, setHasDraft] = useState(!isNew || !config.templates.length);
  const [browsingTemplates, setBrowsingTemplates] = useState(isNew && config.templates.length > 0);
  const [base, setBase] = useState(item);
  const [categoryId, setCategoryId] = useState(() => inventoryCategoryId(item.category));
  const [values, setValues] = useState<Partial<Record<InventoryFieldKey, InventoryFieldValue>>>({});
  const [buffs, setBuffs] = useState(() => getItemBuffs(item, config).map(createItemBuffDraft));
  const [error, setError] = useState("");
  const category = getInventoryCategory(config, categoryId);
  const sameCategory = categoryId === inventoryCategoryId(base.category);
  const template = sameCategory && base.templateId ? config.templates.find(({ id }) => id === base.templateId) : undefined;
  const showBuffEquipmentControl = !category.fields.includes("equipped") && (buffs.length > 0 || (sameCategory && base.equipped));
  const categoryOptions = config.categories.map(({ id, label }) => ({ value: id, label }));
  if (!categoryOptions.some(({ value }) => value === categoryId)) {
    categoryOptions.push({ value: categoryId, label: category.label });
  }
  function getValue(key: InventoryFieldKey) {
    if (key === "armorLayer" && template) return template.layering?.position ?? "main";
    const value = values[key] ?? getInventoryFieldValue(base, config, key);
    if (key === "armorLayer" && categoryId === "helmet" && value === "over") return "";
    return value;
  }

  function setValue(key: InventoryFieldKey, value: InventoryFieldValue) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setError("");
  }

  function chooseTemplate(selected?: InventoryTemplate) {
    const next = createInventoryItem(item.id, config, selected?.item.category ?? categoryId, selected);
    setBase(next);
    setCategoryId(next.category);
    setValues({});
    setBuffs(getItemBuffs(next, config).map(createItemBuffDraft));
    setError("");
    setHasDraft(true);
    setBrowsingTemplates(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let result = sameCategory ? base : {
      ...createInventoryItem(item.id, config, categoryId),
      quantity: base.quantity,
      weight: base.weight,
    };
    const fields = new Set([...category.fields, "quantity", "weight"] as const);
    if (showBuffEquipmentControl) fields.add("equipped");
    for (const key of fields) {
      const field = config.fields[key];
      let value = getValue(key);
      if (field.type === "number") {
        const number = readFieldNumber(value, field);
        if (number === undefined) {
          if (!category.fields.includes(key)) continue;
          setError(`Проверьте значение поля «${field.label}».`);
          return;
        }
        value = number;
      }
      if (field.type === "text" || field.type === "markdown") {
        const text = String(value);
        if ((field.required && !text.trim()) || text.length > field.maxLength) {
          setError(`Проверьте значение поля «${field.label}».`);
          return;
        }
        value = key === "name" ? text.trim() : text;
      }
      result = setInventoryFieldValue(result, config, key, value);
    }
    const appliedBuffs = readDraftBuffs(buffs, config.buffs);
    if (typeof appliedBuffs === "string") {
      setError(appliedBuffs);
      return;
    }
    onApply({ ...result, buffs: appliedBuffs });
  }

  function renderField(key: InventoryFieldKey) {
    const field = config.fields[key];
    const value = getValue(key);
    switch (field.type) {
      case "checkbox":
        return <Checkbox label={field.label} checked={value === true} onChange={(event) => setValue(key, event.currentTarget.checked)} />;
      case "select": {
        const current = String(value);
        const options = field.options.some((option) => option.value === current) || current === ""
          ? field.options
          : [...field.options, { value: current, label: current }];
        return (
          <NativeSelect
            label={field.label}
            data={key === "armorLayer" && categoryId === "helmet" ? options.filter(({ value }) => value !== "over") : options}
            disabled={key === "armorLayer" && !!template}
            value={current}
            onChange={(event) => setValue(key, event.currentTarget.value)}
          />
        );
      }
      case "number":
        return (
          <NumberInput
            label={field.label}
            value={typeof value === "boolean" ? "" : value}
            min={field.min}
            max={field.max}
            allowNegative={field.min < 0}
            allowDecimal={field.allowDecimal}
            decimalSeparator=","
            allowedDecimalSeparators={[",", "."]}
            onChange={(next) => setValue(key, next)}
          />
        );
      case "markdown":
        return (
          <MarkdownEditor
            label={field.label}
            value={String(value)}
            maxLength={field.maxLength}
            required={field.required}
            onChange={(text) => setValue(key, text)}
          />
        );
      case "text":
        return (
          <TextInput
            label={field.label}
            value={String(value)}
            maxLength={field.maxLength}
            required={field.required}
            onChange={(event) => setValue(key, event.currentTarget.value)}
          />
        );
    }
  }

  const form = (
    <form onSubmit={handleSubmit}>
      <Stack gap="md">
        {isNew && config.templates.length > 0 && (
          <Group justify="space-between" gap="xs">
            <Text size="sm" c="dimmed">{sameCategory && base.templateId ? `Шаблон: ${base.name}` : "Свой предмет"}</Text>
            <Button type="button" variant="light" size="compact-sm" onClick={() => setBrowsingTemplates(true)}>Выбрать шаблон</Button>
          </Group>
        )}
        <NativeSelect
          label="Категория"
          data={categoryOptions}
          value={categoryId}
          onChange={(event) => {
            setCategoryId(event.currentTarget.value);
            setError("");
          }}
        />
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          {category.fields.map((key) => (
            <div
              key={key}
              style={key === "name" || config.fields[key].type === "markdown" ? { gridColumn: "1 / -1" } : undefined}
            >
              {renderField(key)}
            </div>
          ))}
        </SimpleGrid>
        {showBuffEquipmentControl && renderField("equipped")}
        <InventoryBuffEditor
          definitions={config.buffs}
          buffs={buffs}
          onChange={(next) => {
            setBuffs(next);
            setError("");
          }}
        />
        {error && <Text role="alert" size="sm" c="red.4">{error}</Text>}
        <Group justify="space-between" gap="sm">
          {!isNew && <Button type="button" variant="subtle" color="red" onClick={onRemove}>Удалить предмет</Button>}
          <Group ml="auto" gap="xs">
            <Button type="button" variant="default" onClick={onClose}>Отмена</Button>
            <Button type="submit">{isNew ? "Добавить предмет" : "Применить изменения"}</Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
  const content = browsingTemplates
    ? <ItemTemplatePicker config={config} hasDraft={hasDraft} onPick={chooseTemplate}
        onBack={() => setBrowsingTemplates(false)} onClose={onClose} />
    : form;
  if (inline) return content;
  return (
    <Modal opened onClose={onClose} title={isNew ? "Добавление предмета" : "Редактирование предмета"} size="lg" centered>
      {content}
    </Modal>
  );
}

export function duplicateInventoryItem(item: InventoryItem): InventoryItem {
  return { ...structuredClone(item), id: crypto.randomUUID(), name: copyEntryLabel(item.name), equipped: false };
}

export function Inventory({ character, config, editing, carryCapacity: capacity, onChange, roundingMode, strength }: InventoryProps) {
  const [editor, setEditor] = useState<{ item: InventoryItem; isNew: boolean } | null>(null);
  const [descriptionId, setDescriptionId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const quality = config.fields.quality;
  const doll = characterEquipment(character, config);
  const describedItem = character.inventory.find(({ id }) => id === descriptionId);
  const removingItem = character.inventory.find(({ id }) => id === removingId);
  const totalWeight = character.inventory.reduce((sum, item) => {
    const itemWeight = multiply(item.weight, item.quantity, defaultRoundingMode, calculationPrecision);
    return add(sum, itemWeight, defaultRoundingMode, calculationPrecision);
  }, calculateWalletWeight(character.wallet));
  const weight = add(totalWeight, 0, roundingMode, 3);
  const quantity = character.inventory.reduce((sum, item) => add(sum, item.quantity, roundingMode), 0);
  const equipped = character.inventory.filter((item) => item.equipped).length;
  const isOverCapacity = weight > capacity;
  const loadFraction = capacity > 0 ? divide(weight, capacity, defaultRoundingMode, calculationPrecision) : Number(isOverCapacity);
  const loadPercent = Math.min(multiply(loadFraction, 100, roundingMode, 2), 100);

  function changeInventory(inventory: InventoryItem[], checkedId?: string) {
    const next = { ...character, inventory, equipment: doll.equipment };
    onChange({ ...next, equipment: characterEquipment(next, config, checkedId).equipment });
  }

  function updateItem(updated: InventoryItem, isNew = false) {
    const inventory = isNew
      ? [...character.inventory, updated]
      : character.inventory.map((item) => item.id === updated.id ? updated : item);
    changeInventory(inventory, updated.id);
  }

  function removeItem(id: string) {
    changeInventory(character.inventory.filter((item) => item.id !== id));
    setRemovingId(null);
  }

  return (
    <Stack gap="lg">
      <PaperDoll doll={doll} editing={editing} onChange={onChange} />
      <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="sm">
        <Paper className="sheet-panel inventory-metric" withBorder p="md">
          <Group gap="xs" mb="xs" wrap="nowrap">
            <Scale aria-hidden="true" size={18} />
            <Text size="sm" fw={600}>Переносимый вес</Text>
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
          <Button leftSection={<Plus size={16} aria-hidden="true" />} onClick={() => setEditor({ item: createInventoryItem(crypto.randomUUID(), config), isNew: true })}>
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
                    <Table.Th scope="col" className="inventory-cell-equipped">{config.fields.equipped.label}</Table.Th>
                    {[
                      config.fields.axeBlade.label,
                      ...combatFields.map((key) => config.fields[key].label),
                      "Перезарядка", "Требуемая сила", "Штраф к роллу", "Урон от тяжести", "Общий урон", "Критический урон (ролл 20)",
                    ].map((label) => (
                      <Table.Th key={label} scope="col">{label}</Table.Th>
                    ))}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {character.inventory.map((item) => {
                    const stats = calculateItemStats(item, strength, roundingMode);
                    const category = getInventoryCategory(config, item.category);
                    const qualityLabel = quality.type === "select" && quality.options.find(({ value }) => value === item.quality)?.label;
                    return (
                      <Table.Tr key={item.id}>
                        <Table.Th scope="row" className="inventory-cell-item">
                          <Group wrap="nowrap" gap="xs" justify="space-between">
                            <div>
                              <UnstyledButton className="inventory-item-name" onClick={() => setDescriptionId(item.id)}>
                                {item.name}
                              </UnstyledButton>
                              {category.fields.includes("quality") && <Text className="sheet-muted" size="xs">{qualityLabel || item.quality}</Text>}
                            </div>
                            <Group wrap="nowrap" gap={4}>
                              <ActionIcon type="button" variant="subtle" color="violet.3" aria-label="Изменить"
                                title="Изменить" onClick={() => setEditor({ item, isNew: false })}>
                                <Pencil size={16} aria-hidden="true" />
                              </ActionIcon>
                              <ActionIcon type="button" variant="subtle" color="violet.3" aria-label={`Дублировать предмет «${item.name}»`}
                                title="Дублировать предмет" onClick={() => updateItem(duplicateInventoryItem(item), true)}>
                                <Copy size={16} aria-hidden="true" />
                              </ActionIcon>
                              <ActionIcon type="button" variant="subtle" color="red.4" aria-label={`Удалить предмет «${item.name}»`}
                                title="Удалить предмет" onClick={() => setRemovingId(item.id)}>
                                <Trash2 size={16} aria-hidden="true" />
                              </ActionIcon>
                            </Group>
                          </Group>
                        </Table.Th>
                        <Table.Td><Badge variant="light" size="sm" color="violet.3">{category.label}</Badge></Table.Td>
                        <Table.Td className="inventory-cell-number">{numberFormat.format(item.quantity)}</Table.Td>
                        <Table.Td className="inventory-cell-number">{numberFormat.format(item.weight)}</Table.Td>
                        <Table.Td className="inventory-cell-equipped">
                          {(item.equipped || category.fields.includes("equipped") || getItemBuffs(item, config).length > 0) && (
                            <Checkbox
                              aria-label={`Экипировка предмета «${item.name}»`}
                              checked={item.equipped}
                              onChange={(event) => updateItem({ ...item, equipped: event.currentTarget.checked })}
                            />
                          )}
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
                        <Table.Td>{numberFormat.format(stats.heavinessDamage)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.damage)}</Table.Td>
                        <Table.Td>{numberFormat.format(stats.critical)}</Table.Td>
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
          <Stack gap="md">
            {describedItem.description.trim()
              ? <MarkdownPreview markdown={describedItem.description} />
              : <Text className="sheet-muted">Описание отсутствует.</Text>}
            <InventoryBuffList buffs={getItemBuffs(describedItem, config)} definitions={config.buffs} />
            {inventoryCategoryId(describedItem.category) === "armor" && (
              <InventoryBuffList
                title="Бонусы типа брони"
                buffs={getArmorTypeBuffs(describedItem, config, config.armorBuffs.find(({ id }) => id === describedItem.details?.armorType))}
                definitions={config.buffs}
              />
            )}
          </Stack>
        </Modal>
      )}

      {removingItem && (
        <Modal opened onClose={() => setRemovingId(null)} title="Удалить предмет" centered>
          <Stack>
            <Text>Удалить из инвентаря предмет «{removingItem.name}»?</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setRemovingId(null)}>Отмена</Button>
              <Button color="red" onClick={() => removeItem(removingItem.id)}>Удалить предмет</Button>
            </Group>
          </Stack>
        </Modal>
      )}

      {editor && (
        <ItemEditor
          item={editor.item}
          config={config}
          isNew={editor.isNew}
          onClose={() => setEditor(null)}
          onApply={(item) => {
            updateItem(item, editor.isNew);
            setEditor(null);
          }}
          onRemove={() => {
            removeItem(editor.item.id);
            setEditor(null);
          }}
        />
      )}
    </Stack>
  );
}
