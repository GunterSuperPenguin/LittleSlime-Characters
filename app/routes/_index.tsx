import {
  json,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from "@remix-run/node";
import {
  Link,
  useBeforeUnload,
  useFetcher,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from "@remix-run/react";
import {
  Alert,
  Button,
  Divider,
  FileInput,
  Group,
  Menu,
  Modal,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
} from "@mantine/core";
import {
  ArrowUp,
  Backpack,
  BookOpen,
  Check,
  CircleAlert,
  Copy,
  Download,
  Ellipsis,
  FileJson,
  Ghost,
  LibraryBig,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ScrollText,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Abilities } from "../components/Abilities";
import { Bonuses } from "../components/Bonuses";
import {
  CharacterHealth,
  Characteristics,
} from "../components/Characteristics";
import { CharacterLibraryModal, type CharacterLibraryOperation } from "../components/CharacterLibraryModal";
import { CharacterPortrait } from "../components/CharacterPortrait";
import { Inventory } from "../components/Inventory";
import { Journal } from "../components/Journal";
import { LevelUpModal } from "../components/LevelUpModal";
import { Magic } from "../components/Magic";
import { NewCharacterModal } from "../components/NewCharacterModal";
import { ReferenceBooks } from "../components/ReferenceBooks";
import { StatsTable } from "../components/SidebarStats";
import { calculateCharacterRules } from "../character-rules";
import { findConfigIdentity, type ConfigLevel } from "../config";
import { nextLevelReward, type LevelUpChoices } from "../level-up";
import { DEFAULT_ROUNDING_MODE, type RoundingMode } from "../math";
import { healthStatus } from "../health";
import { DEFAULT_INVENTORY_CONFIG } from "../inventory-config";
import type { Character } from "../model";
import {
  createCharacter,
  createCharacterFromDraft,
  downloadGitHubConfig,
  getRoundingMode,
  getSelectedConfig,
  getVersion,
  importConfig,
  listCharacters,
  listConfigs,
  loadCharacter,
  loadConfig,
  MAX_CONFIG_BYTES,
  saveCharacter,
  saveRoundingMode,
  selectConfig,
  StorageError,
  updateGitHubConfig,
} from "../storage.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const requestedId = new URL(request.url).searchParams.get("character");
  const [characters, configs, version, roundingOverride] = await Promise.all([
    listCharacters(),
    listConfigs(),
    getVersion(),
    getRoundingMode(),
  ]);
  const id =
    characters.find((entry) => entry.id === requestedId)?.id ??
    characters[0]?.id;
  const [character, activeConfig] = await Promise.all([
    id ? loadCharacter(id, configs) : null,
    getSelectedConfig(configs),
  ]);
  const sheetConfig =
    configs.find(({ id }) => id === character?.configId) ?? activeConfig;
  const rules = sheetConfig ? await loadConfig(sheetConfig.id) : null;
  return json({
    characters,
    character,
    configs,
    activeConfig,
    sheetConfig,
    version,
    roundingOverride,
    roundingMode:
      roundingOverride ?? rules?.roundingMode ?? DEFAULT_ROUNDING_MODE,
    traits: rules?.traits ?? [],
    levels: rules?.levels ?? [],
    bonuses: rules?.bonuses ?? [],
    classes: rules?.classes ?? [],
    races: rules?.races ?? [],
    spells: rules?.spells ?? [],
    referenceBooks: rules?.referenceBooks ?? [],
    inventoryConfig: rules?.inventory ?? DEFAULT_INVENTORY_CONFIG,
  });
}

type Intent =
  | "create-character"
  | "save-character"
  | "level-up-character"
  | "load-config"
  | "import-config"
  | "save-rounding"
  | "download-github-config"
  | "update-github-config";
type ActionResult =
  | { ok: false; message: string; intent?: string }
  | {
      ok: true;
      intent: Intent;
      message: string;
      characterId?: string;
    };

function formText(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function readCharacterForm(form: FormData, field = "character"): unknown {
  try {
    return JSON.parse(formText(form, field));
  } catch {
    throw new StorageError("Не удалось прочитать данные персонажа.", 400);
  }
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json<ActionResult>(
      { ok: false, message: "Для внесения изменений используйте метод POST." },
      { status: 405 }
    );
  }
  const origin = request.headers.get("Origin");
  if (
    (origin && origin !== new URL(request.url).origin) ||
    request.headers.get("Sec-Fetch-Site") === "cross-site"
  ) {
    return json<ActionResult>(
      { ok: false, message: "Откройте приложение по его локальному адресу." },
      { status: 403 }
    );
  }

  let intent: string | undefined;
  try {
    const form = await request.formData();
    intent = formText(form, "intent");
    switch (intent) {
      case "create-character": {
        const character =
          form.has("character") || form.has("configId")
            ? await createCharacterFromDraft(
                formText(form, "configId"),
                readCharacterForm(form)
              )
            : await createCharacter(formText(form, "name"));
        return json<ActionResult>({
          ok: true,
          intent: "create-character",
          characterId: character.id,
          message: "Персонаж создан.",
        });
      }
      case "save-character":
      case "level-up-character": {
        const advancement = intent === "level-up-character" ? readCharacterForm(form, "advancement") : undefined;
        const saved = await saveCharacter(readCharacterForm(form), advancement);
        return json<ActionResult>({
          ok: true,
          intent,
          characterId: saved.id,
          message: intent === "level-up-character" ? "Уровень персонажа повышен." : "Персонаж сохранён.",
        });
      }
      case "load-config": {
        const config = await selectConfig(formText(form, "configId"));
        return json<ActionResult>({
          ok: true,
          intent: "load-config",
          message: `Конфигурация «${config.name}» загружена.`,
        });
      }
      case "download-github-config": {
        const config = await downloadGitHubConfig(formText(form, "githubUrl"));
        return json<ActionResult>({
          ok: true,
          intent: "download-github-config",
          message: `Конфигурация «${config.name}» скачана и выбрана.`,
        });
      }
      case "update-github-config": {
        const config = await updateGitHubConfig(formText(form, "configId"));
        return json<ActionResult>({
          ok: true,
          intent: "update-github-config",
          message: `Конфигурация «${config.name}» обновлена с GitHub.`,
        });
      }
      case "save-rounding": {
        const mode = formText(form, "roundingMode");
        if (mode !== "0" && mode !== "1" && mode !== "2" && mode !== "config") {
          throw new StorageError("Выберите допустимое правило округления.");
        }
        await saveRoundingMode(
          mode === "config" ? null : (Number(mode) as RoundingMode)
        );
        return json<ActionResult>({
          ok: true,
          intent: "save-rounding",
          message: "Правило округления сохранено.",
        });
      }
      case "import-config": {
        const uploads = form.getAll("files").concat(form.getAll("file"));
        if (uploads.length === 0) {
          throw new StorageError("Выберите файлы конфигурации для импорта.");
        }
        const files = [];
        for (const file of uploads) {
          if (typeof file === "string" || !file.name || file.size === 0) {
            throw new StorageError(
              "У каждого файла конфигурации должно быть имя и содержимое."
            );
          }
          if (file.size > MAX_CONFIG_BYTES) {
            throw new StorageError(
              "Размер каждого файла конфигурации не должен превышать 5 МиБ.",
              413
            );
          }
          files.push({ name: file.name, contents: await file.text() });
        }
        const config = await importConfig(formText(form, "configId"), files);
        return json<ActionResult>({
          ok: true,
          intent: "import-config",
          message: `Конфигурация «${config.name}» импортирована и загружена.`,
        });
      }
      default:
        return json<ActionResult>(
          { ok: false, message: "Неизвестное действие." },
          { status: 400 }
        );
    }
  } catch (error) {
    if (error instanceof StorageError) {
      return json<ActionResult>(
        { ok: false, intent, message: error.message },
        { status: error.status }
      );
    }
    console.error(error);
    return json<ActionResult>(
      {
        ok: false,
        intent,
        message:
          "Не удалось выполнить запрос. Проверьте журнал локального сервера.",
      },
      { status: 500 }
    );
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
const combatNumberFormat = new Intl.NumberFormat("ru", {
  maximumSignificantDigits: 15,
});

function fileCount(count: number) {
  const plural = filePluralRules.select(count);
  return `${count} ${
    plural === "one" ? "файл" : plural === "few" ? "файла" : "файлов"
  }`;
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

type LoaderData = ReturnType<typeof useLoaderData<typeof loader>>;

function SettingsModal({
  configs,
  activeConfig,
  roundingOverride,
  onClose,
}: Pick<LoaderData, "configs" | "activeConfig" | "roundingOverride"> & {
  onClose: () => void;
}) {
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [selection, setSelection] = useState<string | null>(
    activeConfig?.id ?? null
  );
  const [files, setFiles] = useState<File[]>([]);
  const [importId, setImportId] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const busy = fetcher.state !== "idle";
  const refreshing = revalidator.state !== "idle";
  const pendingIntent = busy ? fetcher.formData?.get("intent") : undefined;
  const selectedConfig = configs.find(({ id }) => id === selection);

  useEffect(() => {
    setSelection(activeConfig?.id ?? null);
  }, [activeConfig?.id]);

  useEffect(() => {
    if (busy || !fetcher.data?.ok) return;
    if (fetcher.data.intent === "import-config") {
      setFiles([]);
      setImportId("");
    }
    if (fetcher.data.intent === "download-github-config") setGithubUrl("");
  }, [busy, fetcher.data]);

  function submitImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (files.length === 0) return;
    const form = new FormData(event.currentTarget);
    for (const file of files) form.append("files", file);
    fetcher.submit(form, { method: "post", encType: "multipart/form-data" });
  }

  function resultFor(...intents: Intent[]) {
    return !busy && intents.some((intent) => fetcher.data?.intent === intent)
      ? fetcher.data
      : undefined;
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
              defaultValue={
                roundingOverride === null ? "config" : String(roundingOverride)
              }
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
              <Button
                type="submit"
                disabled={busy || refreshing}
                loading={pendingIntent === "save-rounding"}
              >
                Сохранить правило округления
              </Button>
            </Group>
            <FormResult result={resultFor("save-rounding")} />
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="configId" value={selection ?? ""} />
            <Select
              label="Конфигурация"
              description="Выберите установленную конфигурацию."
              data={configs.map(({ id, name }) => ({ value: id, label: name }))}
              renderOption={({ option }) => {
                const config = configs.find(({ id }) => id === option.value);
                return (
                  config && (
                    <Stack
                      gap={1}
                      style={{ minWidth: 0, overflowWrap: "anywhere" }}
                    >
                      <Text size="sm">{config.name}</Text>
                      <Text size="xs" c="dimmed">
                        {[config.author, fileCount(config.files.length)]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </Stack>
                  )
                );
              }}
              value={selection}
              onChange={setSelection}
              placeholder="Конфигурации не найдены"
              allowDeselect={false}
              disabled={busy || configs.length === 0}
            />
            {activeConfig ? (
              <Stack gap={2} style={{ overflowWrap: "anywhere" }}>
                <Text size="sm" c="dimmed">
                  Активная конфигурация
                </Text>
                <Text size="sm" fw={650}>
                  {activeConfig.name}
                </Text>
                {activeConfig.author && (
                  <Text component="small" size="xs" c="dimmed">
                    {activeConfig.author}
                  </Text>
                )}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Активная конфигурация не выбрана.
              </Text>
            )}
            <Group>
              <Button
                type="submit"
                name="intent"
                value="load-config"
                disabled={!selectedConfig || busy || refreshing}
                loading={pendingIntent === "load-config"}
              >
                Загрузить конфигурацию
              </Button>
              {selectedConfig?.githubUrl && (
                <Button
                  type="submit"
                  name="intent"
                  value="update-github-config"
                  variant="light"
                  leftSection={<RefreshCw size={15} />}
                  disabled={busy || refreshing}
                  loading={pendingIntent === "update-github-config"}
                >
                  Обновить с GitHub
                </Button>
              )}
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
            <FormResult
              result={resultFor("load-config", "update-github-config")}
            />
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="intent" value="download-github-config" />
            <TextInput
              label="Ссылка на GitHub"
              name="githubUrl"
              description="Подойдёт ссылка на репозиторий, папку или файл конфигурации."
              placeholder="https://github.com/user/repo"
              inputMode="url"
              autoComplete="url"
              value={githubUrl}
              onChange={(event) => setGithubUrl(event.currentTarget.value)}
              disabled={busy}
              required
            />
            <Group>
              <Button
                type="submit"
                leftSection={<Download size={16} />}
                disabled={!githubUrl.trim() || busy || refreshing}
                loading={pendingIntent === "download-github-config"}
              >
                Скачать с GitHub
              </Button>
            </Group>
            <FormResult result={resultFor("download-github-config")} />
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
              description="Выберите все файлы конфигурации сразу. Если есть main.json, traits.json или bonus.json, добавьте и их."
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
                disabled={files.length === 0 || !importId || busy || refreshing}
                loading={pendingIntent === "import-config"}
              >
                Импортировать и загрузить
              </Button>
            </Group>
            <FormResult result={resultFor("import-config")} />
          </Stack>
        </form>

        <FormResult
          result={!busy && !fetcher.data?.intent ? fetcher.data : undefined}
        />
      </Stack>
    </Modal>
  );
}

function ConfigContents({
  config,
}: {
  config: NonNullable<LoaderData["activeConfig"]>;
}) {
  const counts = [
    [config.castCount, "Заклинания"],
    [config.classesCount, "Классы"],
    [config.racesCount, "Расы"],
    [config.effectsCount, "Эффекты"],
    [config.damageTypesCount, "Типы урона"],
    [config.ruleLinksCount, "Ссылки на правила"],
    [config.bonusCount, "Правила бонусов"],
  ];
  return (
    <Stack gap={2}>
      <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
        {config.files.join(", ")}
      </Text>
      <Text size="sm" c="dimmed">
        {counts
          .filter(([count]) => count)
          .map(([count, label]) => `${label}: ${count}`)
          .join(" · ") || "Справочные записи отсутствуют"}
      </Text>
    </Stack>
  );
}

export default function Workbench() {
  const {
    character,
    characters,
    configs,
    activeConfig,
    sheetConfig,
    version,
    roundingMode,
    roundingOverride,
    traits,
    levels,
    bonuses,
    classes,
    races,
    spells,
    referenceBooks,
    inventoryConfig,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const save = useFetcher<typeof action>();
  const [modal, setModal] = useState<"settings" | "character" | null>(null);
  const [libraryOperation, setLibraryOperation] = useState<CharacterLibraryOperation | null>(null);
  const [drafts, setDrafts] = useState(() => new Map<string, Character>());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [advancement, setAdvancement] = useState<{ base: Character; reward: ConfigLevel } | null>(null);
  const [levelUpError, setLevelUpError] = useState<string | null>(null);
  const submitted = useRef<Character | null>(null);
  const draft = character && (drafts.get(character.id) ?? character);
  const saving = save.state !== "idle";
  const levelUp = advancement?.base.id === draft?.id ? advancement : null;
  const editing = !!draft && (editingId === draft.id || !!levelUp);
  const nextLevel = draft && nextLevelReward(levels, draft.level);
  const dirty = character && draft !== character;
  const hasDrafts = drafts.size > 0;
  const saveError =
    !saving &&
    save.data?.ok === false &&
    save.data.intent !== "level-up-character" &&
    character?.id === submitted.current?.id
      ? save.data.message
      : null;
  const hasSaveError = saveError !== null;

  useBeforeUnload(
    useCallback(
      (event) => {
        if (hasDrafts) {
          event.preventDefault();
          event.returnValue = "";
        }
      },
      [hasDrafts]
    )
  );

  useEffect(() => {
    const lastSubmitted = submitted.current;
    if (saving || !save.data || !lastSubmitted) return;
    if (!save.data.ok) {
      if (save.data.intent === "level-up-character") setLevelUpError(save.data.message);
      return;
    }
    if (save.data.intent === "level-up-character") setAdvancement(null);
    submitted.current = null;
    setDrafts((previous) => {
      if (previous.get(lastSubmitted.id) !== lastSubmitted) return previous;
      const next = new Map(previous);
      next.delete(lastSubmitted.id);
      return next;
    });
  }, [save.data, saving]);

  const openCreatedCharacter = useCallback(
    (id: string) => {
      setModal(null);
      navigate(characterUrl(id));
    },
    [navigate]
  );

  const finishLibraryOperation = useCallback((operation: CharacterLibraryOperation, id: string) => {
    setLibraryOperation(null);
    if (operation.kind === "delete") {
      setDrafts((previous) => {
        if (!previous.has(id)) return previous;
        const next = new Map(previous);
        next.delete(id);
        return next;
      });
      setEditingId((current) => current === id ? null : current);
      if (new URLSearchParams(search).get("character") === id) navigate("/", { replace: true });
    } else {
      setEditingId(null);
      navigate(characterUrl(id));
    }
  }, [navigate, search]);

  function editCharacter(next: Character) {
    setDrafts((previous) => new Map(previous).set(next.id, next));
  }

  function editSheetCharacter(next: Character) {
    if (editing) editCharacter(next);
  }

  function submitLevelUp(choices: LevelUpChoices) {
    if (!levelUp || saving) return;
    setLevelUpError(null);
    submitted.current = levelUp.base;
    save.submit({
      intent: "level-up-character",
      character: JSON.stringify(levelUp.base),
      advancement: JSON.stringify(choices),
    }, { method: "post" });
  }

  function submitCharacter() {
    if (draft && !saving) {
      submitted.current = draft;
      save.submit(
        { intent: "save-character", character: JSON.stringify(draft) },
        { method: "post" }
      );
    }
  }

  const identity = draft
    ? [draft.ancestry, draft.characterClass].filter(Boolean).join(" · ")
    : "";
  const displayName = draft?.name.trim() || "Персонаж без имени";
  const rules = draft
    ? calculateCharacterRules(
        draft,
        findConfigIdentity(races, draft.ancestry),
        findConfigIdentity(classes, draft.characterClass),
        bonuses,
        roundingMode,
        inventoryConfig
      )
    : null;
  const configuredCombat = [
    { label: "Длина хода", value: rules?.turnLength ?? null },
    { label: "Действия", value: rules?.actions ?? null },
    { label: "Контрдействия", value: rules?.counteraction ?? null },
    { label: "КД", value: rules?.kd ?? null },
    { label: "КД головы", value: rules?.helmetKd ?? null },
  ].map(({ label, value }) => ({
    label,
    value:
      value !== null && Number.isFinite(value)
        ? combatNumberFormat.format(value)
        : "—",
  }));
  const maxHealth = rules?.maxHealth ?? 0;
  const status = draft
    ? healthStatus(draft.health, maxHealth, roundingMode)
    : null;

  return (
    <div className="workbench">
      <aside className="workbench-sidebar" aria-label="Навигация по персонажам">
        <div className="workbench-brand">
          <span className="workbench-brand-mark" aria-hidden="true">
            <Ghost size={23} strokeWidth={1.75} />
          </span>
          <span>
            LittleSlime <strong>Персонажи</strong>
          </span>
        </div>

        <div className="workbench-library">
          <div className="workbench-library-header">
            <h2>Персонажи</h2>
            <Group gap={4} wrap="nowrap">
              <button type="button" className="workbench-add" aria-label="Импорт персонажа" title="Импорт персонажа"
                onClick={() => setLibraryOperation({ kind: "import" })}>
                <Upload size={17} />
              </button>
              <button type="button" className="workbench-add" aria-label="Новый персонаж" title="Новый персонаж"
                onClick={() => setModal("character")}>
                <Plus size={18} />
              </button>
            </Group>
          </div>
          <nav className="workbench-character-list" aria-label="Персонажи">
            {characters.map((entry) => (
              <Link
                key={entry.id}
                to={characterUrl(entry.id)}
                className="workbench-character-link"
                aria-current={entry.id === character?.id ? "page" : undefined}
                preventScrollReset
                onClick={() => {
                  if (entry.id !== character?.id) setEditingId(null);
                }}
              >
                <span
                  className="workbench-character-initial"
                  aria-hidden="true"
                >
                  {characterInitial(entry.name)}
                </span>
                <span className="workbench-character-link-name">
                  {entry.name}
                </span>
                {drafts.has(entry.id) ? (
                  <span
                    className="workbench-unsaved-marker"
                    title="Есть несохранённые изменения"
                  />
                ) : null}
              </Link>
            ))}
          </nav>
        </div>

        <div className="workbench-sidebar-bottom">
          <button
            type="button"
            className="workbench-settings-toggle"
            aria-label="Настройки"
            onClick={() => setModal("settings")}
          >
            <Settings size={19} strokeWidth={1.8} />
            <span>
              Настройки
              {activeConfig && (
                <>
                  <span className="workbench-settings-config">
                    {activeConfig.name}
                  </span>
                  {activeConfig.author && <small>{activeConfig.author}</small>}
                </>
              )}
            </span>
          </button>
          <p className="workbench-version" aria-label={`Версия ${version}`}>
            v{version}
          </p>
        </div>
      </aside>

      <div
        className="workbench-content"
        data-has-stats={draft ? "" : undefined}
      >
        {rules && (
          <StatsTable scores={rules.scores} roundingMode={roundingMode} />
        )}
        <main className="workbench-main">
          {draft && rules ? (
            <>
              <header className="workbench-hero workbench-hero-combat">
                <Group className="workbench-sheet-actions" justify="flex-end" gap="xs">
                  <Button type="button" size="compact-sm" variant="subtle" disabled={saving || !nextLevel}
                    leftSection={<ArrowUp size={16} />} onClick={() => {
                      if (!nextLevel) return;
                      setLevelUpError(null);
                      setAdvancement({ base: draft, reward: nextLevel });
                    }}>
                    Повысить уровень
                  </Button>
                  <Button type="button" size="compact-sm" variant={editing ? "filled" : "light"}
                    aria-pressed={editing} disabled={saving} leftSection={<Pencil size={15} />}
                    onClick={() => setEditingId(editing ? null : draft.id)}>
                    Режим редактирования
                  </Button>
                  <Menu position="bottom-end" shadow="md" withinPortal>
                    <Menu.Target>
                      <Button type="button" size="compact-sm" variant="subtle" disabled={saving}
                        aria-label="Действия с персонажем" title="Действия с персонажем">
                        <Ellipsis size={18} />
                      </Button>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item component="a" href={`/character-export/${encodeURIComponent(draft.id)}`}
                        download leftSection={<Download size={16} />}>
                        {dirty ? "Экспорт сохранённой версии в ZIP" : "Экспорт в ZIP"}
                      </Menu.Item>
                      <Menu.Item leftSection={<Copy size={16} />} onClick={() => setLibraryOperation({
                        kind: "duplicate", id: draft.id, name: displayName, dirty: !!dirty,
                      })}>Дублировать персонажа</Menu.Item>
                      <Menu.Divider />
                      <Menu.Item color="red" leftSection={<Trash2 size={16} />} onClick={() => setLibraryOperation({
                        kind: "delete", id: draft.id, name: displayName, dirty: !!dirty,
                      })}>Удалить персонажа</Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </Group>
                <CharacterPortrait
                  key={draft.id}
                  avatar={draft.avatar}
                  initial={characterInitial(displayName)}
                  onChange={(avatar) => {
                    setDrafts((previous) =>
                      new Map(previous).set(draft.id, {
                        ...(previous.get(draft.id) ?? draft),
                        avatar,
                      })
                    );
                  }}
                >
                  <h1>{displayName}</h1>
                  <div className="workbench-identity-details">
                    <span className="workbench-level">
                      Уровень {draft.level}
                    </span>
                    {identity}
                    {draft.configId && sheetConfig && (
                      <span>{sheetConfig.name}</span>
                    )}
                  </div>
                </CharacterPortrait>
                <section
                  className="workbench-combat"
                  aria-label="Боевые характеристики"
                >
                  <dl className="workbench-combat-values">
                    {configuredCombat.map(({ label, value }) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Ментальное КД</dt>
                      <dd>{rules.mentalCd}</dd>
                    </div>
                  </dl>
                  <CharacterHealth
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                    maxHealth={maxHealth}
                    roundingMode={roundingMode}
                    status={status}
                  />
                </section>
                <div className="workbench-save">
                  <Button
                    onClick={submitCharacter}
                    loading={saving}
                    leftSection={<Save size={17} />}
                  >
                    Сохранить персонажа
                  </Button>
                  <span
                    role="status"
                    className={
                      dirty ? "workbench-save-dirty" : "workbench-save-state"
                    }
                  >
                    {saving ? (
                      "Сохранение…"
                    ) : dirty ? (
                      "Есть несохранённые изменения"
                    ) : (
                      <>
                        <Check size={14} /> Все изменения сохранены
                      </>
                    )}
                  </span>
                </div>
                <Bonuses
                  values={rules.values}
                  activeRules={rules.activeRules}
                  combatBuffs={rules.combatBuffs}
                />
              </header>

              {hasSaveError ? (
                <div className="workbench-save-error">
                  <FormResult result={{ ok: false, message: saveError }} />
                </div>
              ) : null}
            </>
          ) : (
            <section className="workbench-hero workbench-hero-empty">
              <h1>Персонажи</h1>
              <Group gap="xs">
                <Button onClick={() => setModal("character")} leftSection={<Plus size={17} />}>
                  Новый персонаж
                </Button>
                <Button variant="light" onClick={() => setLibraryOperation({ kind: "import" })} leftSection={<Upload size={17} />}>
                  Импорт персонажа
                </Button>
              </Group>
            </section>
          )}

          <Tabs
            classNames={{
              list: "workbench-tab-list",
              tab: "workbench-tab",
              panel: "workbench-tab-panel",
            }}
            key={draft ? "sheet" : "reference-only"}
            defaultValue={draft ? "characteristics" : "reference"}
            keepMounted={false}
          >
            <div className="workbench-tabs-scroll">
              <Tabs.List
                aria-label={draft ? "Лист персонажа" : "Разделы приложения"}
              >
                {(draft
                  ? tabs
                  : tabs.filter(({ id }) => id === "reference")
                ).map(({ id, label, icon: Icon }) => (
                  <Tabs.Tab
                    key={id}
                    value={id}
                    leftSection={<Icon size={17} strokeWidth={1.75} />}
                  >
                    {label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </div>
            {draft && rules && (
              <>
                <Tabs.Panel value="characteristics">
                  <Characteristics
                    key={draft.id}
                    character={draft}
                    scores={rules.scores}
                    onChange={editCharacter}
                    onEdit={editSheetCharacter}
                    editing={editing}
                    classes={classes}
                    races={races}
                    roundingMode={roundingMode}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="inventory">
                  <Inventory
                    key={draft.id}
                    character={draft}
                    config={inventoryConfig}
                    carryCapacity={rules.carryCapacity}
                    strength={rules.scores.strength.value}
                    onChange={editCharacter}
                    roundingMode={roundingMode}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="abilities">
                  <Abilities
                    key={draft.id}
                    catalog={traits}
                    character={draft}
                    scores={rules.scores}
                    onChange={editing ? editSheetCharacter : undefined}
                    classes={classes}
                    races={races}
                    levels={levels}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="magic">
                  <Magic
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                    catalog={spells}
                    spellSlots={rules.spellSlots}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="journal">
                  <Journal
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                  />
                </Tabs.Panel>
              </>
            )}
            <Tabs.Panel value="reference" keepMounted>
              <ReferenceBooks key={sheetConfig?.id} books={referenceBooks} />
            </Tabs.Panel>
          </Tabs>
        </main>
      </div>

      {libraryOperation && <CharacterLibraryModal operation={libraryOperation}
        onClose={() => setLibraryOperation(null)} onComplete={finishLibraryOperation} />}
      {levelUp && <LevelUpModal key={levelUp.base.id} base={levelUp.base} reward={levelUp.reward}
        levels={levels} classes={classes} races={races} bonuses={bonuses} catalog={traits}
        inventoryConfig={inventoryConfig} roundingMode={roundingMode}
        saving={saving} error={levelUpError} onClose={() => setAdvancement(null)} onConfirm={submitLevelUp} />}
      {modal === "character" ? (
        <NewCharacterModal
          configs={configs}
          selectedConfigId={activeConfig?.id}
          onClose={() => setModal(null)}
          onCreate={openCreatedCharacter}
        />
      ) : null}
      {modal === "settings" ? (
        <SettingsModal
          configs={configs}
          activeConfig={activeConfig}
          roundingOverride={roundingOverride}
          onClose={() => setModal(null)}
        />
      ) : null}
    </div>
  );
}
