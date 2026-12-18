import { json, type ActionFunctionArgs, type LoaderFunctionArgs } from "@remix-run/node";
import { defaultRoundingMode, type RoundingMode } from "../../utils/math";
import { defaultInventoryConfig } from "../inventory/inventory-config";
import {
  createCharacter,
  createCharacterFromDraft,
  listCharacters,
  loadCharacter,
  saveCharacter,
} from "../../server/storage/character-store.server";
import {
  downloadGitHubConfig,
  getRoundingMode,
  getSelectedConfig,
  importConfig,
  listConfigs,
  loadConfig,
  saveRoundingMode,
  selectConfig,
  updateGitHubConfig,
} from "../../server/storage/config-store.server";
import { getVersion } from "../../server/storage/files.server";
import { maxConfigBytes } from "../../config/config.server";
import { StorageError } from "../../server/storage/storage-json.server";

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
      roundingOverride ?? rules?.roundingMode ?? defaultRoundingMode,
    traits: rules?.traits ?? [],
    levels: rules?.levels ?? [],
    bonuses: rules?.bonuses ?? [],
    classes: rules?.classes ?? [],
    races: rules?.races ?? [],
    spells: rules?.spells ?? [],
    referenceBooks: rules?.referenceBooks ?? [],
    inventoryConfig: rules?.inventory ?? defaultInventoryConfig,
    damageConfig: rules?.damage ?? null,
  });
}

export type Intent =
  | "create-character"
  | "save-character"
  | "level-up-character"
  | "load-config"
  | "import-config"
  | "save-rounding"
  | "download-github-config"
  | "update-github-config";
export type ActionResult =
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
          if (file.size > maxConfigBytes) {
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
