import { Badge, Button, Group, Paper, SimpleGrid, Stack, Text, TextInput, Title, UnstyledButton } from "@mantine/core";
import { ArrowRight, PackagePlus, Search } from "lucide-react";
import { useState } from "react";
import { getInventoryCategory, type InventoryConfig, type InventoryTemplate } from "./inventory-config";
import "../../styles/sheet.css";

const pageSize = 24;
const weightFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

export function ItemTemplatePicker({ config, onPick, onBack, onClose, hasDraft }: {
  config: InventoryConfig;
  onPick: (template?: InventoryTemplate) => void;
  onBack: () => void;
  onClose: () => void;
  hasDraft: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [limit, setLimit] = useState(pageSize);
  const entries = config.templates.map((template) => ({
    template,
    group: getInventoryCategory(config, template.item.category),
  }));
  const categories = [...new Map(entries.map(({ group }) => [group.id, group])).values()];
  const search = query.trim().toLocaleLowerCase();
  const matches = entries.filter(({ template, group }) => (!category || group.id === category)
    && `${template.item.name} ${group.label}`.toLocaleLowerCase().includes(search));
  const quality = config.fields.quality;

  return (
    <Stack gap="sm">
      <Group justify="space-between" gap="sm">
        <Title order={3} size="h5">Шаблоны предметов</Title>
        <Button type="button" variant="light" size="compact-sm" leftSection={<PackagePlus size={16} />} onClick={() => onPick()}>
          Свой предмет
        </Button>
      </Group>
      <TextInput label="Поиск шаблонов" placeholder="Название или категория" value={query} data-autofocus
        leftSection={<Search size={16} aria-hidden="true" />} onChange={(event) => {
          setQuery(event.currentTarget.value);
          setLimit(pageSize);
        }} />
      <Group role="group" aria-label="Категории шаблонов" gap={6}>
        {[{ id: null, label: "Все" }, ...categories].map(({ id, label }) => (
          <Button key={id ?? "all"} type="button" size="compact-xs" variant={id === category ? "light" : "default"}
            aria-pressed={id === category} onClick={() => {
              setCategory(id);
              setLimit(pageSize);
            }}>
            {label}
          </Button>
        ))}
      </Group>
      {matches.length ? (
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
          {matches.slice(0, limit).map(({ template, group }) => {
            const { name, weight } = template.item;
            const qualityLabel = quality.type === "select" && group.fields.includes("quality")
              ? quality.options.find(({ value }) => value === template.item.quality)?.label : undefined;
            return (
              <Paper key={template.id} withBorder className="sheet-panel item-template-card">
                <UnstyledButton type="button" onClick={() => onPick(template)}>
                  <Group wrap="nowrap" gap="sm" justify="space-between">
                    <Stack gap={5}>
                      <Text fw={700} size="sm">{name}</Text>
                      <Group gap={5}>
                        <Badge size="xs" variant="light">{group.label}</Badge>
                        {qualityLabel && <Badge size="xs" variant="outline">{qualityLabel}</Badge>}
                        <Text size="xs" c="dimmed">{weightFormat.format(weight)} кг</Text>
                      </Group>
                    </Stack>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Group>
                </UnstyledButton>
              </Paper>
            );
          })}
        </SimpleGrid>
      ) : <Text size="sm" c="dimmed" role="status">Шаблоны не найдены.</Text>}
      <Group justify="space-between" gap="xs">
        <Button type="button" variant="default" onClick={hasDraft ? onBack : onClose}>{hasDraft ? "Назад" : "Отмена"}</Button>
        {matches.length > limit && <Button type="button" variant="light" onClick={() => setLimit(limit + pageSize)}>Показать ещё</Button>}
      </Group>
    </Stack>
  );
}
