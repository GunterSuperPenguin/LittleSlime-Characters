import {
  Accordion, Alert, Badge, Button, Group, Modal, Paper, Progress, Select, Stack, Text, TextInput, Title,
} from "@mantine/core";
import { useFetcher } from "@remix-run/react";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { calculateCharacterRules } from "../character-rules";
import { findConfigIdentity, type ConfigSummary } from "../config";
import { canStartWithQuality, createInitialCreationScores, getCreationLevels, getCreationProgression, STARTING_ITEM_MAX_QUALITY, validateCreation } from "../creation";
import { createInventoryItem, type InventoryConfig } from "../inventory-config";
import { createEmptyWallet, type Character, type CharacterCreationDraft, type InventoryItem } from "../model";
import type { action } from "../routes/_index";
import type { loader as loadCreationOptions } from "../routes/creation-options";
import { CharacterPortrait } from "./CharacterPortrait";
import { CharacterWallet } from "./Characteristics";
import { CreationStats } from "./CreationStats";
import { ItemEditor } from "./Inventory";
import { MarkdownPreview } from "./MarkdownPreview";

const stages = ["Система", "Данные и происхождение", "Класс", "Характеристики и черты", "Стартовый инвентарь"];
const numberFormat = new Intl.NumberFormat("ru-RU", { maximumSignificantDigits: 15 });

function emptyDraft(): CharacterCreationDraft {
  return {
    name: "", avatar: null, level: 1, ancestry: "", characterClass: "", backstoryId: null,
    traitIds: [], inventory: [], wallet: createEmptyWallet(), ...createInitialCreationScores(),
  };
}

function startingInventoryConfig(config: InventoryConfig): InventoryConfig {
  const quality = config.fields.quality;
  return {
    ...config,
    fields: {
      ...config.fields,
      quality: quality.type === "select" ? {
        ...quality, defaultValue: STARTING_ITEM_MAX_QUALITY,
        options: quality.options.filter(({ value }) => canStartWithQuality(value)),
      } : quality,
    },
    templates: config.templates.flatMap((template) => {
      if (canStartWithQuality(template.item.quality)) return [template];
      if (template.explicitQuality) return [];
      return [{ ...template, item: { ...template.item, quality: STARTING_ITEM_MAX_QUALITY } }];
    }),
  };
}

export function NewCharacterModal({ configs, selectedConfigId, onClose, onCreate }: {
  configs: readonly ConfigSummary[];
  selectedConfigId?: string;
  onClose: () => void;
  onCreate: (id: string) => void;
}) {
  const options = useFetcher<typeof loadCreationOptions>();
  const create = useFetcher<typeof action>();
  const [system, setSystem] = useState(selectedConfigId ?? configs[0]?.id ?? "");
  const [stage, setStage] = useState(0);
  const [draft, setDraft] = useState(emptyDraft);
  const [editor, setEditor] = useState<{ item: InventoryItem; isNew: boolean } | null>(null);
  const [error, setError] = useState("");
  const finished = useRef(false);
  const busy = create.state !== "idle";
  const optionsData = options.data?.id === system ? options.data : undefined;
  const catalog = optionsData?.ok ? optionsData : undefined;
  const { load } = options;

  useEffect(() => {
    if (system) load(`/creation-options?config=${encodeURIComponent(system)}`);
  }, [load, system]);

  useEffect(() => {
    if (!busy && !finished.current && create.data?.ok && create.data.characterId) {
      finished.current = true;
      onCreate(create.data.characterId);
    }
  }, [busy, create.data, onCreate]);

  const character: Character = {
    ...draft, id: "", health: 0, abilities: [], journal: [], spells: [], activeSpellIds: [],
  };
  const classDefinition = catalog && findConfigIdentity(catalog.classes, draft.characterClass);
  const race = catalog && findConfigIdentity(catalog.races, draft.ancestry);
  const levels = catalog ? getCreationLevels(catalog.levels) : [];
  const origins = catalog?.traits.filter(({ category }) => category === "origin") ?? [];
  const origin = origins.find(({ id }) => id === draft.backstoryId);
  const statRules = catalog && stage === 3
    ? calculateCharacterRules({ ...character, inventory: [] }, race, classDefinition, catalog.bonuses, catalog.roundingMode)
    : undefined;
  const startingItems = catalog && stage === 4 ? startingInventoryConfig(catalog.inventory) : undefined;

  function patch(values: Partial<CharacterCreationDraft>) {
    setDraft((current) => ({ ...current, ...values }));
    setError("");
  }

  function selectSystem(next: string | null) {
    if (!next || next === system) return;
    setSystem(next);
    setDraft((current) => ({ ...emptyDraft(), name: current.name, avatar: current.avatar }));
    setError("");
  }

  function nextStage() {
    if (!catalog) return;
    if (stage === 0) {
      if (!levels.some(({ level }) => level === draft.level) && levels[0]) patch({ level: levels[0].level });
    }
    if (stage === 1) {
      if (!draft.name.trim()) {
        setError("Введите имя персонажа.");
        return;
      }
      if (origins.length > 0 && !origin) {
        setError("Выберите происхождение.");
        return;
      }
    }
    if (stage === 2 && catalog.classes.length > 0 && !classDefinition) {
      setError("Выберите класс.");
      return;
    }
    if (stage >= 3) {
      const invalid = validateCreation(character, catalog, catalog.roundingMode);
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    if (stage === stages.length - 1) {
      create.submit({ intent: "create-character", configId: system, character: JSON.stringify(draft) }, { method: "post" });
    } else {
      setError("");
      setStage(stage + 1);
    }
  }

  const { classPoints, abilityPoints, developmentLevel } = getCreationProgression(levels, draft.level);
  const createError = create.data && !create.data.ok ? create.data.message : "";
  const notice = error || (stage === 0 && optionsData && !optionsData.ok ? optionsData.message : "") || createError;

  return (
    <Modal opened onClose={onClose} title="Новый персонаж" size="xl" centered closeOnEscape={!busy} closeOnClickOutside={!busy} withCloseButton={!busy}>
      <Stack gap="md">
        <Group gap="xs" justify="space-between">
          <Title order={2} size="h4">{stages[stage]}</Title>
          <Text size="sm" c="dimmed">Шаг {stage + 1} из {stages.length}</Text>
        </Group>
        <Progress value={(stage + 1) * 100 / stages.length} aria-label="Шаг создания персонажа" size="sm" />

        {stage === 0 && (
          <Select
            label="Система"
            description={configs.length ? undefined : "Добавьте конфигурацию в настройках."}
            data={configs.map(({ id, name, author }) => ({ value: id, label: author ? `${name} · ${author}` : name }))}
            value={system || null}
            onChange={selectSystem}
            searchable
            allowDeselect={false}
            disabled={!configs.length}
          />
        )}

        {stage === 1 && catalog && (
          <>
            <CharacterPortrait avatar={draft.avatar} initial={draft.name.trim().charAt(0).toUpperCase() || "?"} onChange={(avatar) => patch({ avatar })}>
              <TextInput label="Имя" value={draft.name} maxLength={100} required onChange={(event) => patch({ name: event.currentTarget.value })} data-autofocus />
              {draft.avatar && <Button type="button" size="compact-xs" variant="subtle" mt={4} onClick={() => patch({ avatar: null })}>Убрать аватар</Button>}
            </CharacterPortrait>
            <Select label="Уровень" data={levels.map(({ level }) => String(level))} value={String(draft.level)}
              onChange={(value) => value !== null && patch({ level: Number(value) })} allowDeselect={false} />
            {!!catalog.races.length && <Select label="Раса" data={catalog.races.map(({ id, name }) => ({ value: id, label: name }))}
              value={race?.id ?? null} onChange={(value) => patch({ ancestry: catalog.races.find(({ id }) => id === value)?.name ?? "" })} searchable clearable />}
            {!!origins.length && <Select label="Происхождение" required data={origins.map(({ id, name }) => ({ value: id, label: name }))}
              value={draft.backstoryId} onChange={(backstoryId) => patch({ backstoryId })} searchable />}
            {origin?.description && <Paper withBorder p="sm"><MarkdownPreview markdown={origin.description} /></Paper>}
          </>
        )}

        {stage === 2 && catalog && (
          <>
            {catalog.classes.length > 0 ? (
              <Select label="Класс" required data={catalog.classes.map(({ id, name }) => ({ value: id, label: name }))}
                value={classDefinition?.id ?? null} onChange={(value) => patch({ characterClass: catalog.classes.find(({ id }) => id === value)?.name ?? "" })} searchable />
            ) : <Text c="dimmed">В этой конфигурации нет списка классов.</Text>}
            {(classPoints > 0 || abilityPoints > 0 || developmentLevel !== null) && (
              <Group gap="xs">
                {classPoints > 0 && <Badge variant="light">Очки класса: {classPoints}</Badge>}
                {abilityPoints > 0 && <Badge variant="light">Очки способностей: {abilityPoints}</Badge>}
                {developmentLevel !== null && <Badge variant="light">Уровень развития: {developmentLevel}</Badge>}
              </Group>
            )}
            {classDefinition && (
              <Paper withBorder p="sm">
                <Stack gap="xs">
                  {classDefinition.description && <MarkdownPreview markdown={classDefinition.description} />}
                  <Group gap="xs">
                    <Badge variant="light">Множитель здоровья: ×{numberFormat.format(classDefinition.healthMultiplier)}</Badge>
                    {classDefinition.spellSlots > 0 && <Badge variant="light">Ячейки заклинаний: {classDefinition.spellSlots}</Badge>}
                  </Group>
                </Stack>
              </Paper>
            )}
            {classDefinition?.sourceUrl && <Button component="a" href={classDefinition.sourceUrl} target="_blank" rel="noopener noreferrer"
              variant="subtle" size="compact-sm" w="fit-content">Описание класса в справочнике</Button>}
            {classDefinition && classDefinition.abilities.length > 0 && (
              <section>
                <Title order={3} size="h5" mb="xs">Способности класса</Title>
                <Accordion variant="separated" key={classDefinition.id} defaultValue="0">
                  {classDefinition.abilities.map(({ name, description }, index) => (
                    <Accordion.Item key={index} value={String(index)}>
                      <Accordion.Control>{name}</Accordion.Control>
                      <Accordion.Panel><MarkdownPreview markdown={description} /></Accordion.Panel>
                    </Accordion.Item>
                  ))}
                </Accordion>
              </section>
            )}
          </>
        )}

        {stage === 3 && catalog && statRules && (
          <CreationStats character={character} scores={statRules.scores} catalog={catalog.traits} levels={catalog.levels}
            roundingMode={catalog.roundingMode} onChange={patch} />
        )}

        {stage === 4 && startingItems && (
          <>
            {origin?.description && (
              <Paper component="section" withBorder p="sm">
                <Title order={3} size="h5">{origin.name}</Title>
                <MarkdownPreview markdown={origin.description} />
              </Paper>
            )}
            <Group justify="space-between">
              <Text size="sm" c="dimmed">Максимальное качество стартовых предметов — плохое.</Text>
              {!editor && <Button type="button" variant="light" leftSection={<Plus size={16} />} onClick={() => {
                setEditor({ item: createInventoryItem(crypto.randomUUID(), startingItems), isNew: true });
              }}>Добавить предмет</Button>}
            </Group>
            {draft.inventory.length > 0 && (
              <Stack component="ul" gap="xs" m={0} pl="lg">
                {draft.inventory.map((item) => (
                  <li key={item.id}>
                    <Group justify="space-between">
                      <Text size="sm">{item.name} × {item.quantity}</Text>
                      <Button type="button" size="compact-sm" variant="subtle" disabled={!!editor}
                        onClick={() => setEditor({ item, isNew: false })}>Изменить</Button>
                    </Group>
                  </li>
                ))}
              </Stack>
            )}
            {editor && (
              <Paper withBorder p="sm">
                <ItemEditor inline item={editor.item} config={startingItems} isNew={editor.isNew}
                  onClose={() => setEditor(null)}
                  onApply={(item) => {
                    patch({ inventory: editor.isNew ? [...draft.inventory, item] : draft.inventory.map((entry) => entry.id === item.id ? item : entry) });
                    setEditor(null);
                  }}
                  onRemove={() => {
                    patch({ inventory: draft.inventory.filter(({ id }) => id !== editor.item.id) });
                    setEditor(null);
                  }}
                />
              </Paper>
            )}
            <CharacterWallet wallet={draft.wallet} onChange={(wallet) => patch({ wallet })} titleId="creation-wallet-title" />
          </>
        )}

        {notice && <Alert color="red" role="alert">{notice}</Alert>}
        <Group justify="space-between" gap="xs">
          <Button type="button" variant="default" disabled={busy || !!editor} onClick={() => {
            if (stage === 0) onClose();
            else {
              setError("");
              setStage(stage - 1);
            }
          }}>{stage === 0 ? "Отмена" : "Назад"}</Button>
          <Button type="button" disabled={!catalog || !!editor} loading={busy || (stage === 0 && options.state !== "idle")} onClick={nextStage}>
            {stage === stages.length - 1 ? "Создать персонажа" : "Далее"}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
