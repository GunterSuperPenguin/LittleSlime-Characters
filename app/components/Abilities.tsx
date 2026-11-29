import { ActionIcon, Badge, Button, Group, Modal, Paper, SimpleGrid, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { findConfigIdentity, type CharacterScores, type ConfigIdentity, type ConfigTrait } from "../config";
import type { Character, CustomAbility } from "../model";
import { ConfiguredTraits } from "./ConfiguredTraits";
import { MarkdownPreview } from "./MarkdownPreview";
import "./abilities.css";
import "./sheet.css";

type AbilitiesProps = {
  scores: CharacterScores;
  catalog: readonly ConfigTrait[];
  character: Character;
  onChange: (character: Character) => void;
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
};

type EditorProps = {
  ability?: CustomAbility;
  onCancel: () => void;
  onApply: (ability: CustomAbility) => void;
  onRemove: () => void;
};

function AbilityEditor({ ability, onCancel, onApply, onRemove }: EditorProps) {
  const [nameError, setNameError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    if (!name) {
      setNameError("Введите название способности.");
      return;
    }
    onApply({
      id: ability?.id ?? crypto.randomUUID(),
      name,
      description: String(form.get("description") ?? ""),
    });
  }

  return (
    <Modal opened onClose={onCancel} title={ability ? "Редактирование способности" : "Добавление способности"} centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="Название"
            name="name"
            defaultValue={ability?.name}
            maxLength={100}
            error={nameError}
            onChange={() => setNameError("")}
            required
            data-autofocus
          />
          <Textarea
            label="Описание"
            description="Поддерживается Markdown."
            name="description"
            defaultValue={ability?.description}
            maxLength={20000}
            minRows={4}
            maxRows={12}
            autosize
          />
          <Group justify="space-between" gap="sm">
            {ability && <Button variant="subtle" color="red" onClick={onRemove}>Удалить способность</Button>}
            <Group ml="auto" gap="xs">
              <Button variant="default" onClick={onCancel}>Отмена</Button>
              <Button type="submit">{ability ? "Применить изменения" : "Добавить способность"}</Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

const inheritedAbilityLabels = {
  class: {
    heading: "Способности класса",
    noAbilities: "Для этого класса способности не настроены.",
    noIdentity: "Выберите класс из списка на вкладке «Характеристики».",
  },
  race: {
    heading: "Способности расы",
    noAbilities: "Для этой расы способности не настроены.",
    noIdentity: "Выберите расу из списка на вкладке «Характеристики».",
  },
};

function InheritedAbilities({ source, identity }: { source: keyof typeof inheritedAbilityLabels; identity?: ConfigIdentity }) {
  const headingId = `abilities-${source}`;
  const labels = inheritedAbilityLabels[source];

  return (
    <Paper component="section" aria-labelledby={headingId} withBorder p="md" className="sheet-panel abilities-panel">
      <Group justify="space-between" gap="xs" mb="sm">
        <Title id={headingId} className="sheet-title" order={2}>{labels.heading}</Title>
        {identity && <Badge variant="light" color="violet.3" className="abilities-source">{identity.name}</Badge>}
      </Group>
      {identity?.abilities.length ? (
        <Stack gap={0}>
          {identity.abilities.map(({ name, description }, index) => (
            <article className="abilities-inherited" key={`${name}-${index}`}>
              <Title order={3} size="h5">{name}</Title>
              {description && <MarkdownPreview markdown={description} className="abilities-description" />}
            </article>
          ))}
        </Stack>
      ) : (
        <Text size="sm" className="sheet-muted">
          {identity ? labels.noAbilities : labels.noIdentity}
        </Text>
      )}
    </Paper>
  );
}

export function Abilities({ character, scores, onChange, classes, races, catalog }: AbilitiesProps) {
  const [editor, setEditor] = useState<{ ability?: CustomAbility } | null>(null);
  const characterClass = findConfigIdentity(classes, character.characterClass);
  const race = findConfigIdentity(races, character.ancestry);

  function applyAbility(ability: CustomAbility) {
    const abilities = editor?.ability
      ? character.abilities.map((entry) => entry.id === ability.id ? ability : entry)
      : [...character.abilities, ability];
    onChange({ ...character, abilities });
    setEditor(null);
  }

  function removeAbility() {
    onChange({ ...character, abilities: character.abilities.filter(({ id }) => id !== editor?.ability?.id) });
    setEditor(null);
  }

  return (
    <Stack gap="xl">
      <ConfiguredTraits character={character} scores={scores} catalog={catalog} onChange={onChange} />
      <section aria-labelledby="abilities-custom">
        <Group justify="space-between" gap="xs" mb="sm">
          <Title className="sheet-title" order={2} id="abilities-custom">Пользовательские способности</Title>
          <Button leftSection={<Plus size={17} />} onClick={() => setEditor({})}>Добавить способность</Button>
        </Group>
        {character.abilities.length === 0 ? (
          <Paper className="sheet-panel" withBorder py="xl" px="md">
            <Text size="sm" className="sheet-muted" ta="center">Пользовательских способностей пока нет.</Text>
          </Paper>
        ) : (
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
            {character.abilities.map((ability) => (
              <Paper key={ability.id} component="article" className="sheet-panel abilities-panel" withBorder p="md">
                <Group justify="space-between" align="start" gap="xs" wrap="nowrap">
                  <Title order={3} size="h5">{ability.name}</Title>
                  <ActionIcon
                    variant="subtle"
                    aria-label={`Редактировать способность «${ability.name}»`}
                    title={`Редактировать способность «${ability.name}»`}
                    onClick={() => setEditor({ ability })}
                  >
                    <Pencil size={16} />
                  </ActionIcon>
                </Group>
                {ability.description && <MarkdownPreview markdown={ability.description} className="abilities-description" />}
              </Paper>
            ))}
          </SimpleGrid>
        )}
      </section>
      <SimpleGrid className="abilities-inheritance-grid" cols={{ base: 1, md: 2 }} spacing="md">
        <InheritedAbilities source="class" identity={characterClass} />
        <InheritedAbilities source="race" identity={race} />
      </SimpleGrid>
      {editor && <AbilityEditor ability={editor.ability} onCancel={() => setEditor(null)} onApply={applyAbility} onRemove={removeAbility} />}
    </Stack>
  );
}
