import { ActionIcon, Badge, Button, Group, Modal, Paper, SimpleGrid, Stack, Text, Textarea, TextInput, Title } from "@mantine/core";
import { Pencil, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { findConfigIdentity, type ConfigIdentity, type ConfigTrait } from "../config";
import type { Character, CustomAbility } from "../model";
import { ConfiguredTraits } from "./ConfiguredTraits";
import { MarkdownPreview } from "./MarkdownPreview";
import "./abilities.css";
import "./sheet.css";

type AbilitiesProps = {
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
      setNameError("Enter an ability name.");
      return;
    }
    onApply({
      id: ability?.id ?? crypto.randomUUID(),
      name,
      description: String(form.get("description") ?? ""),
    });
  }

  return (
    <Modal opened onClose={onCancel} title={ability ? "Edit ability" : "Add ability"} centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="Name"
            name="name"
            defaultValue={ability?.name}
            maxLength={100}
            error={nameError}
            onChange={() => setNameError("")}
            required
            data-autofocus
          />
          <Textarea
            label="Description"
            description="Supports Markdown."
            name="description"
            defaultValue={ability?.description}
            maxLength={20000}
            minRows={4}
            maxRows={12}
            autosize
          />
          <Group justify="space-between" gap="sm">
            {ability && <Button variant="subtle" color="red" onClick={onRemove}>Remove ability</Button>}
            <Group ml="auto" gap="xs">
              <Button variant="default" onClick={onCancel}>Cancel</Button>
              <Button type="submit">{ability ? "Apply changes" : "Add ability"}</Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function InheritedAbilities({ source, identity }: { source: "Class" | "Race"; identity?: ConfigIdentity }) {
  const headingId = `abilities-${source.toLowerCase()}`;

  return (
    <Paper component="section" aria-labelledby={headingId} withBorder p="md" className="sheet-panel abilities-panel">
      <Group justify="space-between" gap="xs" mb="sm">
        <Title id={headingId} className="sheet-title" order={2}>{source} abilities</Title>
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
          {identity ? `This ${source.toLowerCase()} has no configured abilities.` : `Choose a configured ${source.toLowerCase()} in Characteristics.`}
        </Text>
      )}
    </Paper>
  );
}

export function Abilities({ character, onChange, classes, races, catalog }: AbilitiesProps) {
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
      <ConfiguredTraits character={character} catalog={catalog} onChange={onChange} />
      <section aria-labelledby="abilities-custom">
        <Group justify="space-between" gap="xs" mb="sm">
          <Title className="sheet-title" order={2} id="abilities-custom">Custom abilities</Title>
          <Button leftSection={<Plus size={17} />} onClick={() => setEditor({})}>Add ability</Button>
        </Group>
        {character.abilities.length === 0 ? (
          <Paper className="sheet-panel" withBorder py="xl" px="md">
            <Text size="sm" className="sheet-muted" ta="center">No custom abilities yet.</Text>
          </Paper>
        ) : (
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
            {character.abilities.map((ability) => (
              <Paper key={ability.id} component="article" className="sheet-panel abilities-panel" withBorder p="md">
                <Group justify="space-between" align="start" gap="xs" wrap="nowrap">
                  <Title order={3} size="h5">{ability.name}</Title>
                  <ActionIcon
                    variant="subtle"
                    aria-label={`Edit ${ability.name}`}
                    title={`Edit ${ability.name}`}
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
        <InheritedAbilities source="Class" identity={characterClass} />
        <InheritedAbilities source="Race" identity={race} />
      </SimpleGrid>
      {editor && <AbilityEditor ability={editor.ability} onCancel={() => setEditor(null)} onApply={applyAbility} onRemove={removeAbility} />}
    </Stack>
  );
}
