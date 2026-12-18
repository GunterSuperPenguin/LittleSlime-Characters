import { randomUUID } from "node:crypto";
import { lstat, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { StorageError } from "./storage-json.server";

const appDirectory = process.cwd();
export const dataDirectory = resolve(appDirectory, process.env.LITTLESLIME_DATA_DIR || ".");
export const charactersDirectory = join(dataDirectory, "characters");
export const configsDirectory = join(dataDirectory, "configs");
export const settingsFile = join(dataDirectory, "settings.json");

const pendingWrites = new Map<string, Promise<void>>();

export function withStorageAccess<T>(id: string, operation: () => Promise<T>): Promise<T> {
  const result = (pendingWrites.get(id) ?? Promise.resolve()).then(operation);
  const finished = result.then(() => {}, () => {});
  pendingWrites.set(id, finished);
  return result.finally(() => {
    if (pendingWrites.get(id) === finished) pendingWrites.delete(id);
  });
}

export function getErrorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}

export function isFolderId(value: unknown): value is string {
  return typeof value === "string"
    && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)
    && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(value);
}

export async function findPath(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (getErrorCode(error) !== "ENOENT") {
      throw error;
    }
    return null;
  }
}

export async function listFolders(directory: string): Promise<string[]> {
  const entry = await findPath(directory);
  if (!entry) {
    return [];
  }
  if (!entry.isDirectory()) {
    throw new StorageError("Для хранения данных приложения нужны обычные папки.", 409);
  }
  const entries = await readdir(directory, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && isFolderId(entry.name)).map(({ name }) => name);
}

export async function findDataFile(directory: string, id: string, name: string) {
  if (!isFolderId(id)) {
    throw new StorageError("Недопустимое имя папки.");
  }
  const folder = join(directory, id);
  if (!(await findPath(directory))?.isDirectory() || !(await findPath(folder))?.isDirectory()) {
    throw new StorageError(`Файл ${name} не найден.`, 404);
  }
  const path = join(folder, name);
  const entry = await findPath(path);
  if (!entry?.isFile()) {
    throw new StorageError(`Файл ${name} не найден.`, 404);
  }
  return { path, size: entry.size };
}

export async function writeAtomically(path: string, content: string | Buffer): Promise<void> {
  const temporaryPath = join(dirname(path), `.write-${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, content, { encoding: "utf8", flag: "wx" });
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

export function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function listValidRecords<T>(directory: string, load: (id: string) => Promise<T>): Promise<T[]> {
  const ids = await listFolders(directory);
  const records: T[] = [];
  for (const id of ids) {
    try {
      records.push(await load(id));
    } catch (error) {
      if (!(error instanceof StorageError) && getErrorCode(error) !== "ENOENT") {
        throw error;
      }
    }
  }
  return records;
}

export async function getVersion(): Promise<string> {
  return (await readFile(join(appDirectory, "version.txt"), "utf8")).trim();
}
