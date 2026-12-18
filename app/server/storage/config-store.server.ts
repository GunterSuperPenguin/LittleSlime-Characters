import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getConfigFileName, type ConfigSummary, type ConfigFiles } from "../../config/config";
import { collectConfigFiles, maxConfigBytes, parseConfig, type LoadedConfig } from "../../config/config.server";
import { fetchGitHubConfig } from "../../config/github-config.server";
import { isRecord, parseJson, StorageError } from "./storage-json.server";
import type { RoundingMode } from "../../utils/math";
import {
  dataDirectory,
  configsDirectory,
  settingsFile,
  withStorageAccess,
  getErrorCode,
  isFolderId,
  findPath,
  listFolders,
  writeAtomically,
  jsonText,
  listValidRecords,
} from "./files.server";

const githubSourceFilename = ".github-source.json";
type StoredGitHubSource = { url: string; snapshot: string };

async function findConfigFolder(id: string): Promise<string> {
  if (!isFolderId(id)) {
    throw new StorageError("Некорректный идентификатор конфигурации.");
  }
  const folder = join(configsDirectory, id);
  if (!(await findPath(configsDirectory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError("Папка конфигурации не найдена.", 404);
  }
  return folder;
}

async function readGitHubSource(folder: string): Promise<StoredGitHubSource | null> {
  const path = join(folder, githubSourceFilename);
  const info = await findPath(path);
  if (!info) return null;
  if (!info.isFile() || info.size > 16 * 1024) {
    throw new StorageError("Не удалось прочитать источник конфигурации GitHub.");
  }
  const stored = parseJson(await readFile(path, "utf8"), githubSourceFilename);
  if (!isRecord(stored) || typeof stored.url !== "string" || !stored.url.startsWith("https://github.com/")
    || typeof stored.snapshot !== "string" || !/^\.github-[a-f0-9-]{36}$/.test(stored.snapshot)) {
    throw new StorageError("Некорректный источник конфигурации GitHub.");
  }
  return { url: stored.url, snapshot: stored.snapshot };
}

async function readConfigFiles(folder: string, localRulesOnly = false): Promise<ConfigFiles> {
  if (!(await findPath(folder))?.isDirectory()) {
    throw new StorageError("Папка конфигурации не найдена.", 404);
  }
  const names = (await readdir(folder)).filter((name) => {
    const filename = getConfigFileName(name);
    return localRulesOnly ? filename === "damage-rules.json" : filename !== undefined;
  });
  const files = await Promise.all(names.map(async (name) => {
    const path = join(folder, name);
    const info = await findPath(path);
    if (!info?.isFile()) throw new StorageError(`Файл ${name} не найден.`, 404);
    if (info.size > maxConfigBytes) {
      throw new StorageError(`Размер файла ${name} не должен превышать 5 МиБ.`, 413);
    }
    return { name, contents: await readFile(path, "utf8") };
  }));
  return collectConfigFiles(files);
}

export function loadConfig(id: string): Promise<LoadedConfig> {
  return withStorageAccess(`config:${id.toLowerCase()}`, async () => {
    const folder = await findConfigFolder(id);
    const source = await readGitHubSource(folder);
    const files = await readConfigFiles(source ? join(folder, source.snapshot) : folder);
    const localRules = source ? await readConfigFiles(folder, true) : {};
    const config = parseConfig(id, { ...files, ...localRules });
    if (source) config.summary.githubUrl = source.url;
    return config;
  });
}

export async function listConfigs(): Promise<ConfigSummary[]> {
  const configs = await listValidRecords(configsDirectory, async (id) => (await loadConfig(id)).summary);
  return configs.sort((left, right) => left.id.localeCompare(right.id));
}

async function readSettings(): Promise<Record<string, unknown>> {
  if (!(await findPath(settingsFile))?.isFile()) {
    return {};
  }
  try {
    const settings = parseJson(await readFile(settingsFile, "utf8"), "settings.json");
    return isRecord(settings) ? settings : {};
  } catch (error) {
    if (!(error instanceof StorageError) && getErrorCode(error) !== "ENOENT") {
      throw error;
    }
    return {};
  }
}

let pendingSettingsWrite = Promise.resolve();

function updateSettings(changes: { selectedConfigId: string } | { roundingMode: RoundingMode | null }): Promise<void> {
  const write = pendingSettingsWrite.then(async () => {
    const settings = await readSettings();
    await mkdir(dataDirectory, { recursive: true });
    await writeAtomically(settingsFile, jsonText({ ...settings, ...changes }));
  });
  pendingSettingsWrite = write.catch(() => {});
  return write;
}

export async function getRoundingMode(): Promise<RoundingMode | null> {
  const { roundingMode } = await readSettings();
  return roundingMode === 0 || roundingMode === 1 || roundingMode === 2 ? roundingMode : null;
}

export function saveRoundingMode(roundingMode: RoundingMode | null): Promise<void> {
  return updateSettings({ roundingMode });
}

export async function getSelectedConfig(configs?: readonly ConfigSummary[]): Promise<ConfigSummary | null> {
  const [available, settings] = await Promise.all([configs ?? listConfigs(), readSettings()]);
  return available.find(({ id }) => id === settings.selectedConfigId)
    ?? available.find(({ id }) => id === "dnd-configs-gunter-610c9e76783d")
    ?? available.find(({ id }) => id === "gunter" || id.startsWith("dnd-configs-gunter-"))
    ?? available[0] ?? null;
}

export async function selectConfig(id: string): Promise<ConfigSummary> {
  const { summary } = await loadConfig(id);
  await updateSettings({ selectedConfigId: summary.id });
  return summary;
}

export async function importConfig(id: string, uploads: readonly { name: string; contents: string }[] | string): Promise<ConfigSummary> {
  const folder = id.trim().toLowerCase();
  if (!isFolderId(folder)) {
    throw new StorageError("В имени папки конфигурации должно быть от 1 до 64 символов: латинские буквы, цифры, дефисы или знаки подчёркивания. Начните с буквы или цифры.");
  }
  const files = collectConfigFiles(typeof uploads === "string" ? [{ name: "casts.json", contents: uploads }] : uploads);
  const { summary } = parseConfig(folder, files);
  const existing = await listFolders(configsDirectory);
  if (existing.some((id) => id.toLowerCase() === folder)) {
    throw new StorageError(`Папка «${folder}» уже существует.`, 409);
  }
  await mkdir(configsDirectory, { recursive: true });
  const destination = join(configsDirectory, folder);
  const staging = await mkdtemp(join(configsDirectory, ".import-"));
  try {
    for (const [name, contents] of Object.entries(files)) {
      await writeFile(join(staging, name), contents, { encoding: "utf8", flag: "wx" });
    }
    try {
      await rename(staging, destination);
    } catch (error) {
      if (await findPath(destination)) {
        throw new StorageError(`Папка «${folder}» уже существует.`, 409);
      }
      throw error;
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  try {
    await updateSettings({ selectedConfigId: folder });
  } catch (error) {
    for (const name of summary.files) await rm(join(destination, name), { force: true });
    await rmdir(destination);
    throw error;
  }
  return summary;
}

async function writeGitHubSnapshot(folder: string, url: string, files: ConfigFiles): Promise<void> {
  const snapshot = `.github-${randomUUID()}`;
  const path = join(folder, snapshot);
  await mkdir(path);
  try {
    for (const [name, contents] of Object.entries(files)) {
      await writeFile(join(path, name), contents, { encoding: "utf8", flag: "wx" });
    }
    // Publish only complete snapshots. A failed download or write leaves the old source active.
    await writeAtomically(join(folder, githubSourceFilename), jsonText({ url, snapshot }));
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
}

export async function downloadGitHubConfig(url: string): Promise<ConfigSummary> {
  const { sourceUrl, suggestedId, uploads } = await fetchGitHubConfig(url);
  const suffix = createHash("sha256").update(sourceUrl).digest("hex").slice(0, 12);
  const prefix = isFolderId(suggestedId) ? suggestedId.slice(0, 51) : "github-config";
  const id = `${prefix}-${suffix}`;
  const files = collectConfigFiles(uploads);
  const { summary } = parseConfig(id, files);
  return withStorageAccess(`config:${id}`, async () => {
    await mkdir(configsDirectory, { recursive: true });
    if (!(await findPath(configsDirectory))?.isDirectory()) {
      throw new StorageError("Для хранения данных приложения нужны обычные папки.", 409);
    }
    const destination = join(configsDirectory, id);
    if (await findPath(destination)) {
      throw new StorageError("Эта конфигурация уже скачана. Воспользуйтесь кнопкой обновления.", 409);
    }
    const staging = await mkdtemp(join(configsDirectory, ".import-"));
    try {
      await writeGitHubSnapshot(staging, sourceUrl, files);
      await rename(staging, destination);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    try {
      await updateSettings({ selectedConfigId: id });
    } catch (error) {
      await rm(destination, { recursive: true, force: true });
      throw error;
    }
    return { ...summary, githubUrl: sourceUrl };
  });
}

export function updateGitHubConfig(id: string): Promise<ConfigSummary> {
  return withStorageAccess(`config:${id.toLowerCase()}`, async () => {
    const folder = await findConfigFolder(id);
    const source = await readGitHubSource(folder);
    if (!source) throw new StorageError("У этой конфигурации нет источника на GitHub.");

    const { uploads } = await fetchGitHubConfig(source.url);
    const files = collectConfigFiles(uploads);
    const localRules = await readConfigFiles(folder, true);
    const { summary } = parseConfig(id, { ...files, ...localRules });
    await writeGitHubSnapshot(folder, source.url, files);
    await rm(join(folder, source.snapshot), { recursive: true, force: true }).catch((error: unknown) => console.error(error));
    return { ...summary, githubUrl: source.url };
  });
}
