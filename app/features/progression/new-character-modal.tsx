import {
  Accordion,
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  Paper,
  Progress,
  Select,
  SimpleGrid,
  Slider,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useFetcher } from "@remix-run/react";
import { Copy, Heart, Plus, Scale, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { calculateCharacterRules } from "../character/character-rules";
import { findConfigIdentity, type ConfigSummary } from "../../config/config";
import {
  canStartWithQuality,
  createInitialCreationScores,
  getCreationClassRankLimit,
  getCreationLevels,
  getCreationProgression,
  startingItemMaxQuality,
  validateCreation,
  validateCreationDevelopment,
} from "./creation";
import { createInventoryItem, type InventoryConfig } from "../inventory/inventory-config";
import { createEmptyWallet, type Character, type CharacterCreationDraft } from "../../models/character";
import type { InventoryItem } from "../../models/inventory";
import type { action } from "../workbench/workbench.server";
import type { loader as loadCreationOptions } from "../../routes/creation-options";
import { CharacterPortrait } from "../character/character-portrait";
import { CharacterWallet } from "../character/characteristics";
import { ClassDevelopmentTree } from "./class-development-tree";
import { CreationCard, identityCardDetail } from "./creation-card";
import { CreationStats } from "./creation-stats";
import { duplicateInventoryItem, ItemEditor } from "../inventory/inventory";
import { MarkdownPreview } from "../../components/markdown-preview";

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
        ...quality, defaultValue: startingItemMaxQuality,
        options: quality.options.filter(({ value }) => canStartWithQuality(value)),
      } : quality,
    },
    templates: config.templates.flatMap((template) => {
      if (canStartWithQuality(template.item.quality)) return [template];
      if (template.explicitQuality) return [];
      return [{ ...template, item: { ...template.item, quality: startingItemMaxQuality } }];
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
  const levelIndex = Math.max(0, levels.findIndex(({ level }) => level === draft.level));
  const { classPoints, abilityPoints } = getCreationProgression(levels, draft.level);
  const origins = catalog?.traits.filter(({ category }) => category === "origin") ?? [];
  const origin = origins.find(({ id }) => id === draft.backstoryId);
  const preview = catalog && stage > 0
    ? calculateCharacterRules(character, race, classDefinition, catalog.bonuses, catalog.roundingMode, catalog.inventory)
    : undefined;
  // Trait prerequisites exclude equipment, including when returning from the inventory step.
  const traitScores = catalog && stage === 3 && draft.inventory.some((item) => item.equipped)
    ? calculateCharacterRules({ ...character, inventory: [] }, race, classDefinition, catalog.bonuses, catalog.roundingMode).scores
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
      if (catalog.races.length > 0 && !race) {
        setError("Выберите расу.");
        return;
      }
      if (origins.length > 0 && !origin) {
        setError("Выберите происхождение.");
        return;
      }
      if (draft.classDevelopment?.length && validateCreationDevelopment(character, classDefinition, levels)) {
        patch({ classDevelopment: [] });
      }
    }
    if (stage === 2) {
      const invalid = catalog.classes.length > 0 && !classDefinition
        ? "Выберите класс."
        : validateCreationDevelopment(character, classDefinition, levels);
      if (invalid) {
        setError(invalid);
        return;
      }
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

  const createError = create.data && !create.data.ok ? create.data.message : "";
  const notice = error || (stage === 0 && optionsData && !optionsData.ok ? optionsData.message : "") || createError;

  const title = (
    <Group component="span" gap="sm">
      Новый персонаж
      {preview && (
        <Group component="span" gap="xs" aria-live="polite">
          <Badge component="span" variant="light" color="pink" leftSection={<Heart size={14} aria-hidden="true" />}>
            Макс. ХП: {numberFormat.format(preview.maxHealth)}
          </Badge>
          <Badge component="span" variant="light" leftSection={<Scale size={14} aria-hidden="true" />}>
            Грузоподъёмность: {numberFormat.format(preview.carryCapacity)}
          </Badge>
        </Group>
      )}
    </Group>
  );

  return (
    <Modal opened onClose={onClose} title={title} size="xl" centered closeOnEscape={!busy} closeOnClickOutside={!busy} withCloseButton={!busy}>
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
            <Stack gap="xs">
              <Text fw={600}>Уровень: {levels[levelIndex]?.level}</Text>
              {levels.length > 1 && <Slider
                thumbLabel="Уровень"
                min={0} max={levels.length - 1} step={1} value={levelIndex}
                scale={(index) => levels[index]?.level ?? levels[levelIndex].level}
                marks={[{ value: 0, label: levels[0].level }, { value: levels.length - 1, label: levels.at(-1)?.level }]}
                mb="md"
                onChange={(index) => patch({ level: levels[index].level })}
              />}
            </Stack>
            {catalog.races.length > 0 && <section aria-labelledby="creation-race-title">
              <Title id="creation-race-title" order={3} size="h5" mb="xs">Раса</Title>
              <SimpleGrid cols={{ base: 1, xs: 2, sm: 3 }} spacing="xs">
                {catalog.races.map((entry) => (
                  <CreationCard key={entry.id} name={entry.name} description={entry.description}
                    detail={identityCardDetail(entry)} selected={race?.id === entry.id} onClick={() => patch({ ancestry: entry.name })} />
                ))}
              </SimpleGrid>
              {race?.description && <Paper withBorder p="sm" mt="xs"><MarkdownPreview markdown={race.description} /></Paper>}
            </section>}
            {origins.length > 0 && <section aria-labelledby="creation-background-title">
              <Title id="creation-background-title" order={3} size="h5" mb="xs">Происхождение</Title>
              <SimpleGrid cols={{ base: 1, xs: 2, sm: 3 }} spacing="xs">
                {origins.map(({ id, name, description }) => (
                  <CreationCard key={id} name={name} description={description}
                    selected={draft.backstoryId === id} onClick={() => patch({ backstoryId: id })} />
                ))}
              </SimpleGrid>
            </section>}
            {origin?.description && <Paper withBorder p="sm"><MarkdownPreview markdown={origin.description} /></Paper>}
          </>
        )}

        {stage === 2 && catalog && (
          <>
            {catalog.classes.length > 0 ? (
              <SimpleGrid cols={{ base: 1, xs: 2, sm: 3 }} spacing="xs" role="group" aria-label="Класс">
                {catalog.classes.map((entry) => (
                  <CreationCard key={entry.id} name={entry.name}
                    description={entry.description || entry.abilities.map(({ name }) => name).join(" · ")}
                    detail={identityCardDetail(entry)} selected={classDefinition?.id === entry.id}
                    onClick={() => {
                      if (classDefinition?.id !== entry.id) patch({ characterClass: entry.name, classDevelopment: [] });
                    }} />
                ))}
              </SimpleGrid>
            ) : <Text c="dimmed">В этой конфигурации нет списка классов.</Text>}
            {abilityPoints > 0 && <Badge variant="light">Очки способностей: {abilityPoints}</Badge>}
            {classPoints > 0 && <ClassDevelopmentTree required characterClass={classDefinition} points={classPoints}
              rankLimit={getCreationClassRankLimit(levels, draft.level)} development={draft.classDevelopment ?? []}
              onChange={(classDevelopment) => patch({ classDevelopment })} />}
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

        {stage === 3 && catalog && preview && (
          <CreationStats character={character} scores={preview.scores} traitScores={traitScores} catalog={catalog.traits} levels={catalog.levels}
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
              {!editor && <Button type="button" variant="light" disabled={busy} leftSection={<Plus size={16} />} onClick={() => {
                setEditor({ item: createInventoryItem(crypto.randomUUID(), startingItems), isNew: true });
              }}>Добавить предмет</Button>}
            </Group>
            {draft.inventory.length > 0 && (
              <Stack component="ul" gap="xs" m={0} pl="lg">
                {draft.inventory.map((item) => (
                  <li key={item.id}>
                    <Group justify="space-between">
                      <Text size="sm">{item.name} × {item.quantity}</Text>
                      <Group gap={4} wrap="nowrap">
                        <Button type="button" size="compact-sm" variant="subtle" disabled={busy || !!editor}
                          onClick={() => setEditor({ item, isNew: false })}>Изменить</Button>
                        <ActionIcon type="button" variant="subtle" color="violet.3" disabled={busy || !!editor}
                          aria-label={`Дублировать предмет «${item.name}»`} title="Дублировать предмет"
                          onClick={() => patch({ inventory: [...draft.inventory, duplicateInventoryItem(item)] })}>
                          <Copy size={16} aria-hidden="true" />
                        </ActionIcon>
                        <ActionIcon type="button" variant="subtle" color="red.4" disabled={busy || !!editor}
                          aria-label={`Удалить предмет «${item.name}»`} title="Удалить предмет"
                          onClick={() => patch({ inventory: draft.inventory.filter(({ id }) => id !== item.id) })}>
                          <Trash2 size={16} aria-hidden="true" />
                        </ActionIcon>
                      </Group>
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
