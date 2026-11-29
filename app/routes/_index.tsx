import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { Link, useBeforeUnload, useFetcher, useLoaderData, useNavigate, useRevalidator } from "@remix-run/react";
import { Alert, Button, Divider, FileInput, Group, Modal, Select, Stack, Tabs, Text, TextInput } from "@mantine/core";
import {
  Backpack, BookOpen, Check, CircleAlert, FileJson, Ghost, LibraryBig, Plus, RefreshCw,
  Save, ScrollText, Settings, Sparkles, WandSparkles,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Abilities } from "../components/Abilities";
import { CharacterHealth, Characteristics } from "../components/Characteristics";
import { Inventory } from "../components/Inventory";
import { Journal } from "../components/Journal";
import { Magic } from "../components/Magic";
import { ReferenceBooks } from "../components/ReferenceBooks";
import { SidebarStats, StatsTable } from "../components/SidebarStats";
import { calculateCharacterScores, calculateMaxHealth, findConfigIdentity, getSpellSlots, normalizeConfigIdentity } from "../config";
import { CALCULATION_PRECISION, DEFAULT_ROUNDING_MODE, Multiply, type RoundingMode } from "../math";
import { healthStatus } from "../health";
import { EDITABLE_COMBAT_FIELDS, type Character } from "../model";
import {
  createCharacter, getRoundingMode, getSelectedConfig, getVersion, importConfig, listCharacters, listConfigs,
  loadCharacter, loadConfig, MAX_CONFIG_BYTES, saveCharacter, saveRoundingMode, selectConfig, StorageError,
} from "../storage.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const requestedId = new URL(request.url).searchParams.get("character");
  const [characters, configs, version, roundingOverride] = await Promise.all([
    listCharacters(),
    listConfigs(),
    getVersion(),
    getRoundingMode(),
  ]);
  const id = characters.find((entry) => entry.id === requestedId)?.id ?? characters[0]?.id;
  const [character, activeConfig] = await Promise.all([
    id ? loadCharacter(id) : null,
    getSelectedConfig(configs),
  ]);
  const rules = activeConfig ? await loadConfig(activeConfig.id) : null;
  return json({
    characters, character, configs, activeConfig, version, roundingOverride,
    roundingMode: roundingOverride ?? rules?.roundingMode ?? DEFAULT_ROUNDING_MODE,
    traits: rules?.traits ?? [],
    classes: rules?.classes ?? [], races: rules?.races ?? [], spells: rules?.spells ?? [],
    referenceBooks: rules?.referenceBooks ?? [],
  });
}

type Intent = "create-character" | "save-character" | "load-config" | "import-config" | "save-rounding";
type ActionResult = { ok: false; message: string } | {
  ok: true;
  intent: Intent;
  message: string;
  characterId?: string;
};

function formText(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json<ActionResult>({ ok: false, message: "Для внесения изменений используйте метод POST." }, { status: 405 });
  }
  const origin = request.headers.get("Origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    return json<ActionResult>({ ok: false, message: "Откройте приложение по его локальному адресу." }, { status: 403 });
  }

  try {
    const form = await request.formData();
    switch (formText(form, "intent")) {
      case "create-character": {
        const character = await createCharacter(formText(form, "name"));
        return json<ActionResult>({
          ok: true, intent: "create-character", characterId: character.id, message: "Персонаж создан.",
        });
      }
      case "save-character": {
        let character: unknown;
        try {
          character = JSON.parse(formText(form, "character"));
        } catch {
          throw new StorageError("Не удалось прочитать данные персонажа.", 400);
        }
        const saved = await saveCharacter(character);
        return json<ActionResult>({
          ok: true, intent: "save-character", characterId: saved.id, message: "Персонаж сохранён.",
        });
      }
      case "load-config": {
        const config = await selectConfig(formText(form, "configId"));
        return json<ActionResult>({
          ok: true, intent: "load-config", message: `Конфигурация «${config.id}» загружена.`,
        });
      }
      case "save-rounding": {
        const mode = formText(form, "roundingMode");
        if (mode !== "0" && mode !== "1" && mode !== "2" && mode !== "config") {
          throw new StorageError("Выберите допустимое правило округления.");
        }
        await saveRoundingMode(mode === "config" ? null : Number(mode) as RoundingMode);
        return json<ActionResult>({ ok: true, intent: "save-rounding", message: "Правило округления сохранено." });
      }
      case "import-config": {
        const uploads = form.getAll("files").concat(form.getAll("file"));
        if (uploads.length === 0) {
          throw new StorageError("Выберите файлы конфигурации для импорта.");
        }
        const files = [];
        for (const file of uploads) {
          if (typeof file === "string" || !file.name || file.size === 0) {
            throw new StorageError("У каждого файла конфигурации должно быть имя и содержимое.");
          }
          if (file.size > MAX_CONFIG_BYTES) {
            throw new StorageError("Размер каждого файла конфигурации не должен превышать 5 МиБ.", 413);
          }
          files.push({ name: file.name, contents: await file.text() });
        }
        const config = await importConfig(formText(form, "configId"), files);
        return json<ActionResult>({
          ok: true, intent: "import-config", message: `Конфигурация «${config.id}» импортирована и загружена.`,
        });
      }
      default:
        return json<ActionResult>({ ok: false, message: "Неизвестное действие." }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof StorageError) {
      return json<ActionResult>({ ok: false, message: error.message }, { status: error.status });
    }
    console.error(error);
    return json<ActionResult>({
      ok: false, message: "Не удалось выполнить запрос. Проверьте журнал локального сервера.",
    }, { status: 500 });
  }
}

const tabs = [
  { id: "characteristics", label: "Характеристики", icon: ScrollText },
  { id: "inventory", label: "Инвентарь", icon: Backpack },
  { id: "abilities", label: "Способности", icon: Sparkles },
  { id: "magic", label: "Магия", icon: WandSparkles },
  { id: "journal", label: "Дневник", icon: BookOpen },
  { id: "reference", label: "Справочники", icon: LibraryBig },
];

const dialogClassNames = {
  content: "workbench-dialog",
  header: "workbench-dialog-header",
  title: "workbench-dialog-title",
};

const filePluralRules = new Intl.PluralRules("ru");
const combatNumberFormat = new Intl.NumberFormat("ru", { maximumSignificantDigits: 15 });

function fileCount(count: number) {
  const plural = filePluralRules.select(count);
  return `${count} ${plural === "one" ? "файл" : plural === "few" ? "файла" : "файлов"}`;
}

function characterUrl(id: string) {
  return `?${new URLSearchParams({ character: id })}`;
}

function characterInitial(name: string) {
  return [...name.trim()][0]?.toUpperCase() ?? "?";
}

function FormResult({ result }: { result?: ActionResult }) {
  if (!result) return null;
  return (
    <Alert
      icon={result.ok ? <Check size={17} /> : <CircleAlert size={17} />}
      color={result.ok ? "teal" : "red"}
      role={result.ok ? "status" : "alert"}
    >
      {result.message}
    </Alert>
  );
}

function NewCharacterModal({ onClose, onCreate }: { onClose: () => void; onCreate: (id: string) => void }) {
  const fetcher = useFetcher<typeof action>();
  const result = fetcher.data;
  const busy = fetcher.state !== "idle";
  const finished = useRef(false);

  useEffect(() => {
    if (!busy && !finished.current && result?.ok && result.characterId) {
      finished.current = true;
      onCreate(result.characterId);
    }
  }, [busy, onCreate, result]);

  return (
    <Modal
      opened
      onClose={onClose}
      title="Новый персонаж"
      classNames={dialogClassNames}
      centered
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <fetcher.Form method="post">
        <Stack gap="md">
          <input type="hidden" name="intent" value="create-character" />
          <TextInput name="name" label="Имя" placeholder="Например, Роуэн Эшвейл" maxLength={100} required data-autofocus />
          <FormResult result={result && !result.ok ? result : undefined} />
          <Group justify="flex-end">
            <Button type="button" variant="default" disabled={busy} onClick={onClose}>Отмена</Button>
            <Button type="submit" leftSection={<Plus size={16} />} loading={busy}>Создать персонажа</Button>
          </Group>
        </Stack>
      </fetcher.Form>
    </Modal>
  );
}

type LoaderData = ReturnType<typeof useLoaderData<typeof loader>>;

function SettingsModal({ configs, activeConfig, roundingOverride, onClose }: Pick<LoaderData, "configs" | "activeConfig" | "roundingOverride"> & { onClose: () => void }) {
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [selection, setSelection] = useState<string | null>(activeConfig?.id ?? null);
  const [files, setFiles] = useState<File[]>([]);
  const [importId, setImportId] = useState("");
  const busy = fetcher.state !== "idle";
  const refreshing = revalidator.state !== "idle";

  useEffect(() => {
    setSelection(activeConfig?.id ?? null);
  }, [activeConfig?.id]);

  useEffect(() => {
    if (!busy && fetcher.data?.ok && fetcher.data.intent === "import-config") {
      setFiles([]);
      setImportId("");
    }
  }, [busy, fetcher.data]);

  function submitImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (files.length === 0) return;
    const form = new FormData(event.currentTarget);
    for (const file of files) form.append("files", file);
    fetcher.submit(form, { method: "post", encType: "multipart/form-data" });
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title="Настройки"
      classNames={dialogClassNames}
      centered
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <Stack gap="lg">
        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="intent" value="save-rounding" />
            <Select
              name="roundingMode"
              label="Правило округления"
              defaultValue={roundingOverride === null ? "config" : String(roundingOverride)}
              allowDeselect={false}
              disabled={busy || refreshing}
              data={[
                { value: "config", label: "По умолчанию из конфигурации" },
                { value: "0", label: "0 · До ближайшего значения" },
                { value: "1", label: "1 · В меньшую сторону" },
                { value: "2", label: "2 · В большую сторону" },
              ]}
            />
            <Group>
              <Button type="submit" disabled={busy || refreshing} loading={busy && fetcher.formData?.get("intent") === "save-rounding"}>
                Сохранить правило округления
              </Button>
            </Group>
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="intent" value="load-config" />
            <input type="hidden" name="configId" value={selection ?? ""} />
            <Select
              label="Конфигурация"
              description="Загрузите конфигурацию из локальной папки configs."
              data={configs.map(({ id, files }) => ({ value: id, label: `${id} · ${fileCount(files.length)}` }))}
              value={selection}
              onChange={setSelection}
              placeholder="Конфигурации не найдены"
              allowDeselect={false}
              disabled={busy || configs.length === 0}
            />
            <Text size="sm" c="dimmed">
              {activeConfig ? `Активная конфигурация: ${activeConfig.id}` : "Активная конфигурация не выбрана."}
            </Text>
            {activeConfig && <ConfigContents config={activeConfig} />}
            <Group>
              <Button type="submit" disabled={!selection || refreshing} loading={busy && fetcher.formData?.get("intent") === "load-config"}>
                Загрузить конфигурацию
              </Button>
              <Button
                type="button"
                variant="subtle"
                leftSection={<RefreshCw size={15} />}
                loading={refreshing}
                disabled={busy}
                onClick={() => revalidator.revalidate()}
              >
                Обновить список
              </Button>
            </Group>
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <form onSubmit={submitImport}>
          <Stack gap="sm">
            <input type="hidden" name="intent" value="import-config" />
            <Text fw={650}>Импорт конфигурации</Text>
            <TextInput
              label="Имя папки конфигурации"
              name="configId"
              description="Используйте латинские буквы, цифры, дефисы или знаки подчёркивания. Начните с буквы или цифры."
              placeholder="Например, my-campaign"
              required
              maxLength={64}
              pattern={"[A-Za-z0-9][A-Za-z0-9_\\-]{0,63}"}
              value={importId}
              onChange={(event) => setImportId(event.currentTarget.value)}
              disabled={busy}
            />
            <FileInput
              label="Файлы конфигурации"
              description="Выберите все файлы конфигурации сразу. Если есть main.json и traits.json, добавьте и их."
              placeholder="Выберите файлы конфигурации"
              leftSection={<FileJson size={17} />}
              multiple
              value={files}
              onChange={setFiles}
              clearable
              disabled={busy}
            />
            <Group justify="flex-start">
              <Button
                type="submit"
                variant="light"
                disabled={files.length === 0 || !importId || refreshing || (busy && fetcher.formData?.get("intent") !== "import-config")}
                loading={busy && fetcher.formData?.get("intent") === "import-config"}
              >
                Импортировать и загрузить
              </Button>
            </Group>
          </Stack>
        </form>

        <FormResult result={busy ? undefined : fetcher.data} />
      </Stack>
    </Modal>
  );
}

function ConfigContents({ config }: { config: NonNullable<LoaderData["activeConfig"]> }) {
  const counts = [
    [config.castCount, "Заклинания"],
    [config.classesCount, "Классы"],
    [config.racesCount, "Расы"],
    [config.effectsCount, "Эффекты"],
    [config.damageTypesCount, "Типы урона"],
    [config.ruleLinksCount, "Ссылки на правила"],
  ];
  return (
    <Stack gap={2}>
      <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>{config.files.join(", ")}</Text>
      <Text size="sm" c="dimmed">
        {counts.filter(([count]) => count).map(([count, label]) => `${label}: ${count}`).join(" · ") || "Справочные записи отсутствуют"}
      </Text>
    </Stack>
  );
}

export default function Workbench() {
  const { character, characters, configs, activeConfig, version, roundingMode, roundingOverride, traits, classes, races, spells, referenceBooks } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const save = useFetcher<typeof action>();
  const [modal, setModal] = useState<"settings" | "character" | null>(null);
  const [drafts, setDrafts] = useState(() => new Map<string, Character>());
  const submitted = useRef<Character | null>(null);
  const draft = character && (drafts.get(character.id) ?? character);
  const saving = save.state !== "idle";
  const dirty = character && draft !== character;
  const hasDrafts = drafts.size > 0;
  const saveError = !saving && save.data?.ok === false && character?.id === submitted.current?.id
    ? save.data.message
    : null;
  const hasSaveError = saveError !== null;

  useBeforeUnload(useCallback((event) => {
    if (hasDrafts) {
      event.preventDefault();
      event.returnValue = "";
    }
  }, [hasDrafts]));

  useEffect(() => {
    const lastSubmitted = submitted.current;
    if (saving || !save.data?.ok || !lastSubmitted) return;
    submitted.current = null;
    setDrafts((previous) => {
      if (previous.get(lastSubmitted.id) !== lastSubmitted) return previous;
      const next = new Map(previous);
      next.delete(lastSubmitted.id);
      return next;
    });
  }, [save.data, saving]);

  const openCreatedCharacter = useCallback((id: string) => {
    setModal(null);
    navigate(characterUrl(id));
  }, [navigate]);

  function editCharacter(next: Character) {
    setDrafts((previous) => new Map(previous).set(next.id, next));
  }

  function submitCharacter() {
    if (draft && !saving) {
      submitted.current = draft;
      save.submit({ intent: "save-character", character: JSON.stringify(draft) }, { method: "post" });
    }
  }

  const identity = draft ? [draft.ancestry, draft.characterClass].filter(Boolean).join(" · ") : "";
  const displayName = draft?.name.trim() || "Персонаж без имени";
  const className = draft?.characterClass ?? "";
  const configuredClass = findConfigIdentity(classes, className);
  const configuredRace = draft ? findConfigIdentity(races, draft.ancestry) : undefined;
  const movement = configuredRace?.movement;
  const turnLength = movement?.baseStickLength != null
    ? Multiply(movement.baseStickLength, movement.stickLengthMultiplier, DEFAULT_ROUNDING_MODE, CALCULATION_PRECISION)
    : null;
  const configuredCombat = [
    { label: "Длина хода", value: turnLength },
    { label: "Действия", value: movement?.actions ?? null },
    { label: "Контрдействия", value: movement?.counteraction ?? null },
  ].map(({ label, value }) => ({
    label,
    value: value !== null && Number.isFinite(value) ? combatNumberFormat.format(value) : "—",
  }));
  const scores = draft ? calculateCharacterScores(draft, configuredRace, configuredClass) : null;
  const maxHealth = draft && scores ? calculateMaxHealth(scores.constitution.value, draft.level, classes, className, roundingMode) : 0;
  const magicalTriad = [className, ...(configuredClass?.aliases ?? [])].some((name) =>
    ["druid", "mage", "sorcerer", "друид", "маг", "чародей"].includes(normalizeConfigIdentity(name)),
  );
  const mentalCd = scores ? Multiply(scores.intelligence.value, magicalTriad ? 4 : 2, roundingMode) : 0;
  const status = draft ? healthStatus(draft.health, maxHealth, roundingMode) : null;

  return (
    <div className="workbench">
      <aside className="workbench-sidebar" aria-label="Навигация по персонажам">
        <div className="workbench-brand">
          <span className="workbench-brand-mark" aria-hidden="true"><Ghost size={23} strokeWidth={1.75} /></span>
          <span>LittleSlime <strong>Персонажи</strong></span>
        </div>

        <div className="workbench-library">
          <div className="workbench-library-header">
            <h2>Персонажи</h2>
            <button
              type="button"
              className="workbench-add"
              aria-label="Новый персонаж"
              title="Новый персонаж"
              onClick={() => setModal("character")}
            ><Plus size={18} /></button>
          </div>
          <nav className="workbench-character-list" aria-label="Персонажи">
            {characters.map((entry) => (
              <Link
                key={entry.id}
                to={characterUrl(entry.id)}
                className="workbench-character-link"
                aria-current={entry.id === character?.id ? "page" : undefined}
                preventScrollReset
              >
                <span className="workbench-character-initial" aria-hidden="true">{characterInitial(entry.name)}</span>
                <span className="workbench-character-link-name">{entry.name}</span>
                {drafts.has(entry.id) ? <span className="workbench-unsaved-marker" title="Есть несохранённые изменения" /> : null}
              </Link>
            ))}
          </nav>
        </div>

        {draft && <SidebarStats character={draft} maxHealth={maxHealth} status={status} />}

        <div className="workbench-sidebar-bottom">
          <button type="button" className="workbench-settings-toggle" aria-label="Настройки" onClick={() => setModal("settings")}>
            <Settings size={19} strokeWidth={1.8} />
            <span>
              Настройки
              {activeConfig ? <small>{activeConfig.id}</small> : null}
            </span>
          </button>
          <p className="workbench-version" aria-label={`Версия ${version}`}>v{version}</p>
        </div>
      </aside>

      <div className="workbench-content" data-has-stats={draft ? "" : undefined}>
        {scores && <StatsTable scores={scores} roundingMode={roundingMode} />}
        <main className="workbench-main">
          {draft ? (
            <>
              <header className="workbench-hero workbench-hero-combat">
                <div className="workbench-identity">
                  <div className="workbench-portrait" aria-hidden="true">{characterInitial(displayName)}</div>
                  <div className="workbench-identity-text">
                    <h1>{displayName}</h1>
                    <div className="workbench-identity-details">
                      <span className="workbench-level">Уровень {draft.level}</span>
                      {identity}
                    </div>
                  </div>
                </div>
                <section className="workbench-combat" aria-label="Боевые характеристики">
                  <dl className="workbench-combat-values">
                    {configuredCombat.map(({ label, value }) => (
                      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                    ))}
                    {EDITABLE_COMBAT_FIELDS.map(({ key, label }) => (
                      <div key={key}><dt>{label}</dt><dd>{draft[key] ?? "—"}</dd></div>
                    ))}
                    <div><dt>Ментальное КД</dt><dd>{mentalCd}</dd></div>
                  </dl>
                  <CharacterHealth key={draft.id} character={draft} onChange={editCharacter} maxHealth={maxHealth} roundingMode={roundingMode} status={status} />
                </section>
                <div className="workbench-save">
                  <Button onClick={submitCharacter} loading={saving} leftSection={<Save size={17} />}>
                    Сохранить персонажа
                  </Button>
                  <span role="status" className={dirty ? "workbench-save-dirty" : "workbench-save-state"}>
                    {saving ? "Сохранение…" : dirty ? "Есть несохранённые изменения" : <><Check size={14} /> Все изменения сохранены</>}
                  </span>
                </div>
              </header>

              {hasSaveError ? <div className="workbench-save-error"><FormResult result={{ ok: false, message: saveError }} /></div> : null}
            </>
          ) : (
            <section className="workbench-hero workbench-hero-empty">
              <h1>Персонажи</h1>
              <Button onClick={() => setModal("character")} leftSection={<Plus size={17} />}>Новый персонаж</Button>
            </section>
          )}

          <Tabs
            classNames={{ list: "workbench-tab-list", tab: "workbench-tab", panel: "workbench-tab-panel" }}
            key={draft ? "sheet" : "reference-only"}
            defaultValue={draft ? "characteristics" : "reference"}
            keepMounted={false}
          >
            <div className="workbench-tabs-scroll">
              <Tabs.List aria-label={draft ? "Лист персонажа" : "Разделы приложения"}>
                {(draft ? tabs : tabs.filter(({ id }) => id === "reference")).map(({ id, label, icon: Icon }) => (
                  <Tabs.Tab key={id} value={id} leftSection={<Icon size={17} strokeWidth={1.75} />}>
                    {label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </div>
            {draft && scores && (
              <>
                <Tabs.Panel value="characteristics">
                  <Characteristics key={draft.id} character={draft} scores={scores} configuredCombat={configuredCombat} onChange={editCharacter} classes={classes} races={races} roundingMode={roundingMode} />
                </Tabs.Panel>
                <Tabs.Panel value="inventory">
                  <Inventory key={draft.id} character={draft} strength={scores.strength.value} onChange={editCharacter} roundingMode={roundingMode} />
                </Tabs.Panel>
                <Tabs.Panel value="abilities">
                  <Abilities key={draft.id} catalog={traits} character={draft} scores={scores} onChange={editCharacter} classes={classes} races={races} />
                </Tabs.Panel>
                <Tabs.Panel value="magic">
                  <Magic
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                    catalog={spells}
                    spellSlots={getSpellSlots(classes, draft.characterClass)}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="journal">
                  <Journal key={draft.id} character={draft} onChange={editCharacter} />
                </Tabs.Panel>
              </>
            )}
            <Tabs.Panel value="reference" keepMounted>
              <ReferenceBooks key={activeConfig?.id} books={referenceBooks} />
            </Tabs.Panel>
          </Tabs>
        </main>
      </div>

      {modal === "character" ? <NewCharacterModal onClose={() => setModal(null)} onCreate={openCreatedCharacter} /> : null}
      {modal === "settings" ? <SettingsModal configs={configs} activeConfig={activeConfig} roundingOverride={roundingOverride} onClose={() => setModal(null)} /> : null}
    </div>
  );
}
