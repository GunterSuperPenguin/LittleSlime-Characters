import { Badge, Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useId } from "react";
import type { CharacterScores, ConfigTrait, ConfigTraitChoice } from "../../config/config";
import { canChooseCreationTraits } from "../progression/creation";
import type { Character } from "../../models/character";
import { traitBlock } from "./traits";
import { CreationCard } from "../progression/creation-card";
import { MarkdownPreview } from "../../components/markdown-preview";

export const traitCategoryLabels = new Map([
  ["origin", "Происхождение"],
  ["general", "Общие"],
  ["rare", "Редкие"],
  ["epic", "Эпические"],
  ["legendary", "Легендарные"],
]);

export function TraitCards({ character, scores, catalog, choices, existing = [], onChange }: {
  character: Character;
  scores: CharacterScores;
  catalog: readonly ConfigTrait[];
  choices: readonly ConfigTraitChoice[];
  existing?: readonly string[];
  onChange: (traitIds: string[]) => void;
}) {
  const headingId = useId();
  const selectedIds = character.traitIds.filter((id) => !existing.includes(id));
  const traitLimit = choices.reduce((total, choice) => total + choice.count, 0);
  const chosen = catalog.filter(({ category, id }) => category !== "origin" && selectedIds.includes(id));
  const available = catalog.filter(({ category, id }) => category !== "origin" && !existing.includes(id)
    && (selectedIds.includes(id) || choices.some((choice) => choice.categories.includes(category))));

  return (
    <Stack component="section" aria-labelledby={headingId} gap="sm">
      <Group justify="space-between" gap="xs">
        <Title id={headingId} order={3} size="h4">Черты</Title>
        {traitLimit > 0 && <Badge variant="light">Выбрано: {selectedIds.length} / {traitLimit}</Badge>}
      </Group>
      {traitLimit === 0 && <Text size="sm" c="dimmed">На этом уровне дополнительные черты недоступны.</Text>}
      {choices.length > 0 && (
        <Group gap="xs">
          {choices.map(({ categories, count }, index) => (
            <Badge key={index} variant="outline">
              {categories.map((category) => traitCategoryLabels.get(category) ?? category).join(" / ")} · {count}
            </Badge>
          ))}
        </Group>
      )}
      {available.length > 0 && (
        <SimpleGrid cols={{ base: 1, xs: 2, sm: 3 }} spacing="xs">
          {available.map((trait) => {
            const { id, name, category, description } = trait;
            const selected = selectedIds.includes(id);
            const blocked = traitBlock(character, trait, catalog, scores)
              ?? (!selected && !canChooseCreationTraits([...chosen, trait], choices) ? "Для этой категории закончились доступные места." : null);
            return (
              <Stack key={id} gap={4}>
                <CreationCard name={name} description={description} detail={traitCategoryLabels.get(category) ?? category}
                  selected={selected} disabled={!selected && !!blocked} onClick={() => onChange(
                    selected ? character.traitIds.filter((entry) => entry !== id) : [...character.traitIds, id]
                  )} />
                {(description || trait.prerequisites || blocked) && <details className="creation-card-info">
                  <summary>{blocked ?? "Описание черты"}</summary>
                  {description && <MarkdownPreview markdown={description} />}
                  {trait.prerequisites && <MarkdownPreview markdown={trait.prerequisites} />}
                </details>}
              </Stack>
            );
          })}
        </SimpleGrid>
      )}
      {selectedIds.filter((id) => !chosen.some((trait) => trait.id === id)).map((id) => (
        <CreationCard key={id} name="Недоступная черта" selected
          onClick={() => onChange(character.traitIds.filter((entry) => entry !== id))} />
      ))}
      {selectedIds.length > 0 && !canChooseCreationTraits(chosen, choices) && (
        <Text size="sm" c="orange.3">Уберите лишние черты, чтобы уложиться в доступные места.</Text>
      )}
    </Stack>
  );
}
