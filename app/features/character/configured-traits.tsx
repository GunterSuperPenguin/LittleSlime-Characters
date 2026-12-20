import { Button, Group, Paper, Select, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { CharacterScores, ConfigTrait } from "../../config/config";
import type { Character } from "../../models/character";
import { traitBlock } from "./traits";
import { MarkdownPreview } from "../../components/markdown-preview";

const traitCategoryLabels = new Map([
  ["general", "Общая"],
  ["rare", "Редкая"],
  ["epic", "Эпическая"],
]);

export function ConfiguredTraits({ character, scores, catalog, onChange }: {
  character: Character;
  scores: CharacterScores;
  catalog: readonly ConfigTrait[];
  onChange?: (character: Character) => void;
}) {
  const [selection, setSelection] = useState<string | null>(null);
  const origins = catalog.filter((trait) => trait.category === "origin");
  const available = catalog.filter((trait) => trait.category !== "origin" && !character.traitIds.includes(trait.id));
  const backstory = origins.find((trait) => trait.id === character.backstoryId);
  const selected = available.find((trait) => trait.id === selection);
  const blocked = selected && traitBlock(character, selected, catalog, scores);

  if (!catalog.length && !character.backstoryId && !character.traitIds.length) return null;

  return (
    <Paper className="sheet-panel" withBorder p="md">
      <Stack gap="md">
        <Title order={2} className="sheet-title">Происхождение и черты</Title>
        {onChange ? <Select
          label="Происхождение"
          placeholder="Выберите происхождение"
          clearable
          searchable
          data={origins.map((trait) => ({
            value: trait.id,
            label: trait.name,
            disabled: !!traitBlock({ ...character, backstoryId: trait.id }, trait, catalog, scores),
          }))}
          value={backstory?.id ?? null}
          onChange={(backstoryId) => onChange({ ...character, backstoryId })}
        /> : <div>
          <Text size="sm" c="dimmed">Происхождение</Text>
          <Text fw={600}>{backstory?.name ?? (character.backstoryId ? "Недоступное происхождение" : "—")}</Text>
        </div>}
        {backstory?.description && <MarkdownPreview markdown={backstory.description} />}
        {onChange && character.backstoryId && !backstory && (
          <Button variant="light" onClick={() => onChange({ ...character, backstoryId: null })}>Сбросить недоступное происхождение</Button>
        )}
        {onChange && <Select
          label="Черта"
          placeholder="Выберите черту"
          searchable
          data={available.map(({ id, name, category }) => ({ value: id, label: `${name} · ${traitCategoryLabels.get(category) ?? category}` }))}
          value={selected?.id ?? null}
          onChange={setSelection}
        />}
        {onChange && selected && (
          <Stack gap="xs">
            {selected.description && <MarkdownPreview markdown={selected.description} />}
            {selected.prerequisites && <MarkdownPreview markdown={selected.prerequisites} />}
            {blocked && <Text c="orange.3" size="sm">{blocked}</Text>}
            <Group>
              <Button disabled={!!blocked} onClick={() => {
                if (traitBlock(character, selected, catalog, scores)) return;
                onChange({ ...character, traitIds: [...character.traitIds, selected.id] });
                setSelection(null);
              }}>Добавить черту</Button>
            </Group>
          </Stack>
        )}
        {character.traitIds.map((id) => {
          const trait = catalog.find((entry) => entry.id === id);
          return (
            <Stack key={id} gap="xs">
              <Group justify="space-between">
                <Title order={3} size="h5">{trait?.name ?? "Недоступная черта"}</Title>
                {onChange && <Button variant="subtle" onClick={() => onChange({
                  ...character, traitIds: character.traitIds.filter((entry) => entry !== id),
                })}>Удалить черту</Button>}
              </Group>
              {trait?.description && <MarkdownPreview markdown={trait.description} />}
            </Stack>
          );
        })}
      </Stack>
    </Paper>
  );
}
