import { Button, Group, Paper, Select, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { ConfigTrait } from "../config";
import type { Character } from "../model";
import { traitBlock } from "../traits";
import { MarkdownPreview } from "./MarkdownPreview";

export function ConfiguredTraits({ character, catalog, onChange }: {
  character: Character;
  catalog: readonly ConfigTrait[];
  onChange: (character: Character) => void;
}) {
  const [selection, setSelection] = useState<string | null>(null);
  const origins = catalog.filter((trait) => trait.category === "origin");
  const available = catalog.filter((trait) => trait.category !== "origin" && !character.traitIds.includes(trait.id));
  const backstory = origins.find((trait) => trait.id === character.backstoryId);
  const selected = available.find((trait) => trait.id === selection);
  const blocked = selected && traitBlock(character, selected, catalog);

  if (!catalog.length && !character.backstoryId && !character.traitIds.length) return null;

  return (
    <Paper className="sheet-panel" withBorder p="md">
      <Stack gap="md">
        <Title order={2} className="sheet-title">Backstory and traits</Title>
        <Select
          label="Backstory"
          placeholder="Choose a backstory"
          clearable
          searchable
          data={origins.map((trait) => ({
            value: trait.id,
            label: trait.name,
            disabled: !!traitBlock({ ...character, backstoryId: trait.id }, trait, catalog),
          }))}
          value={backstory?.id ?? null}
          onChange={(backstoryId) => onChange({ ...character, backstoryId })}
        />
        {backstory?.description && <MarkdownPreview markdown={backstory.description} />}
        {character.backstoryId && !backstory && (
          <Button variant="light" onClick={() => onChange({ ...character, backstoryId: null })}>Clear unavailable backstory</Button>
        )}
        <Select
          label="Trait"
          placeholder="Choose a trait"
          searchable
          data={available.map(({ id, name, category }) => ({ value: id, label: `${name} · ${category}` }))}
          value={selected?.id ?? null}
          onChange={setSelection}
        />
        {selected && (
          <Stack gap="xs">
            {selected.description && <MarkdownPreview markdown={selected.description} />}
            {selected.prerequisites && <MarkdownPreview markdown={selected.prerequisites} />}
            {blocked && <Text c="orange.3" size="sm">{blocked}</Text>}
            <Group>
              <Button disabled={!!blocked} onClick={() => {
                if (traitBlock(character, selected, catalog)) return;
                onChange({ ...character, traitIds: [...character.traitIds, selected.id] });
                setSelection(null);
              }}>Add trait</Button>
            </Group>
          </Stack>
        )}
        {character.traitIds.map((id) => {
          const trait = catalog.find((entry) => entry.id === id);
          return (
            <Stack key={id} gap="xs">
              <Group justify="space-between">
                <Title order={3} size="h5">{trait?.name ?? "Unavailable trait"}</Title>
                <Button variant="subtle" onClick={() => onChange({
                  ...character, traitIds: character.traitIds.filter((entry) => entry !== id),
                })}>Remove trait</Button>
              </Group>
              {trait?.description && <MarkdownPreview markdown={trait.description} />}
            </Stack>
          );
        })}
      </Stack>
    </Paper>
  );
}
