import { configFileNames, getConfigFileName } from "./config";
import { maxConfigBytes } from "./config.server";
import { isRecord, StorageError } from "../server/storage/storage-json.server";

const apiOrigin = "https://api.github.com";
const rawOrigin = "https://raw.githubusercontent.com";
const maxMetadataBytes = 2 * 1024 * 1024;
const commitPattern = /^[a-f0-9]{40}$/i;

interface GitHubLocation {
  owner: string;
  repo: string;
  mode: "root" | "tree" | "file";
  path: string[];
}

interface GitHubDirectory {
  ref: string | null;
  commit: string;
  directory: string[];
  filename?: string;
}

function invalidLink(): StorageError {
  return new StorageError("Вставьте HTTPS-ссылку на общедоступный репозиторий, папку или файл конфигурации на GitHub.");
}

function parseGitHubLocation(input: string): GitHubLocation {
  const trimmed = input.trim();
  if (trimmed.length > 2048 || /[\\\x00-\x1f\x7f]/.test(trimmed)) throw invalidLink();
  let url: URL;
  let parts: string[];
  try {
    const originalPath = /^https:\/\/[^/?#]+([^?#]*)/i.exec(trimmed)?.[1] ?? "";
    if (originalPath.split("/").map(decodeURIComponent).some((part) => part === "." || part === "..")) {
      throw invalidLink();
    }
    url = new URL(trimmed);
    parts = url.pathname.replace(/^\/|\/$/g, "").split("/").map(decodeURIComponent);
  } catch {
    throw invalidLink();
  }

  if (url.protocol !== "https:" || url.username || url.password || url.port
    || (url.hostname !== "github.com" && url.hostname !== "raw.githubusercontent.com")
    || parts.some((part) => !part || part === "." || part === ".." || /[\\\x00-\x1f\x7f]/.test(part))) {
    throw invalidLink();
  }

  const [account, repository, ...path] = parts;
  const repo = repository?.replace(/\.git$/i, "").toLowerCase();
  if (!account || !/^[a-z0-9][a-z0-9-]{0,38}$/i.test(account)
    || !repo || !/^[a-z0-9._-]{1,100}$/.test(repo) || repo === "." || repo === "..") {
    throw invalidLink();
  }
  const owner = account.toLowerCase();
  if (url.hostname === "raw.githubusercontent.com") {
    return { owner, repo, mode: "file", path };
  }
  if (path.length === 0) return { owner, repo, mode: "root", path };
  const [route, ...location] = path;
  if (route === "tree" || route === "blob" || route === "raw") {
    return { owner, repo, mode: route === "tree" ? "tree" : "file", path: location };
  }
  throw invalidLink();
}

async function readBoundedText(response: Response, limit: number, message: string): Promise<string> {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw new StorageError(message, 413);
  }
  const reader = response.body?.getReader();
  if (!reader) return "";

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new StorageError(message, 413);
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof TypeError && error.message.includes("encoded data")) {
      throw new StorageError("GitHub вернул файл с некорректной кодировкой UTF-8.");
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function readMetadata(response: Response): Promise<unknown> {
  const text = await readBoundedText(response, maxMetadataBytes, "GitHub вернул слишком большой список файлов.");
  try {
    return JSON.parse(text);
  } catch {
    throw new StorageError("GitHub вернул некорректные данные.", 502);
  }
}

function gitHubRequest(url: URL, signal: AbortSignal, accept = "application/vnd.github+json"): Promise<Response> {
  return fetch(url, {
    signal,
    redirect: "error",
    cache: "no-store",
    headers: { Accept: accept, "X-GitHub-Api-Version": "2022-11-28" },
  });
}

async function requireSuccess(response: Response): Promise<void> {
  if (response.ok) return;
  await response.body?.cancel();
  if (response.status === 429 || (response.status === 403
    && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")))) {
    throw new StorageError("Превышен лимит запросов к GitHub. Повторите попытку позже.", 429);
  }
  if (response.status === 404 || response.status === 403 || response.status === 409) {
    throw new StorageError("GitHub не нашёл общедоступный репозиторий, ветку или файл по этой ссылке.", 404);
  }
  throw new StorageError(`GitHub вернул ошибку ${response.status}.`, 502);
}

function encodePath(parts: readonly string[]) {
  return parts.map(encodeURIComponent).join("/");
}

async function resolveGitHubCommit(repository: string, ref: string | null, signal: AbortSignal): Promise<string | undefined> {
  const repositoryApi = `${apiOrigin}/repos/${repository}`;
  let commit: unknown;
  if (ref === null) {
    const url = new URL(`${repositoryApi}/commits`);
    url.searchParams.set("per_page", "1");
    const response = await gitHubRequest(url, signal);
    await requireSuccess(response);
    const commits = await readMetadata(response);
    commit = Array.isArray(commits) && isRecord(commits[0]) ? commits[0].sha : undefined;
  } else {
    const url = new URL(`${repositoryApi}/commits/${encodeURIComponent(ref)}`);
    const response = await gitHubRequest(url, signal, "application/vnd.github.sha");
    if (response.status === 404 || response.status === 422) {
      await response.body?.cancel();
      return undefined;
    }
    await requireSuccess(response);
    commit = (await readBoundedText(response, 512, "GitHub вернул слишком длинный идентификатор версии.")).trim();
  }
  if (typeof commit !== "string" || !commitPattern.test(commit)) {
    throw new StorageError("GitHub не вернул идентификатор версии репозитория.", 502);
  }
  return commit;
}

async function resolveDirectory(location: GitHubLocation, resolveCommit: (ref: string | null) => Promise<string | undefined>): Promise<GitHubDirectory> {
  const { mode } = location;
  if (mode === "root") {
    const commit = await resolveCommit(null);
    if (!commit) throw new StorageError("GitHub не вернул идентификатор версии репозитория.", 404);
    return { ref: null, commit, directory: [] };
  }

  const path = [...location.path];
  const filename = mode === "file" ? path.pop() : undefined;
  if (mode === "file" && (!filename || !getConfigFileName(filename))) {
    throw new StorageError("В ссылке должен быть указан поддерживаемый файл конфигурации.");
  }

  // Raw URLs may include refs/heads or refs/tags. An encoded slash can mark a complete ref.
  const separatedNamespace = path[0] === "refs" && (path[1] === "heads" || path[1] === "tags") ? path[1] : null;
  if (separatedNamespace) path.splice(0, 2);
  const prefixedRef = /^refs\/(heads|tags)\/(.+)$/.exec(path[0] ?? "");
  if (prefixedRef) path[0] = prefixedRef[2];
  const namespace = separatedNamespace ?? prefixedRef?.[1];
  if (path.length === 0) throw invalidLink();

  // GitHub web URLs do not delimit slash-containing branch names from directory paths.
  const attempts = prefixedRef || path[0].includes("/") ? 1 : path.length;
  for (let length = 1; length <= attempts; length++) {
    const refParts = path.slice(0, length).flatMap((part) => part.split("/"));
    const directory = path.slice(length);
    if (refParts.some((part) => !part || part === "." || part === "..") || directory.some((part) => part.includes("/"))) {
      throw invalidLink();
    }
    const ref = refParts.join("/");
    const qualifiedRef = namespace ? `${namespace}/${ref}` : ref;
    const commit = await resolveCommit(qualifiedRef);
    if (commit) {
      return { ref: namespace ? `refs/${namespace}/${ref}` : ref, commit, directory, filename };
    }
  }
  throw new StorageError("GitHub не нашёл ветку, тег или версию по этой ссылке.", 404);
}

function parseGitAdvertisement(text: string): Map<string, string> {
  const bytes = Buffer.from(text);
  const refs = new Map<string, string>();
  const invalid = () => new StorageError("GitHub вернул некорректный список ссылок репозитория.", 502);
  let position = 0;
  let sawService = false;
  let finished = false;
  while (position < bytes.length) {
    const header = bytes.subarray(position, position + 4).toString("ascii");
    if (!/^[0-9a-f]{4}$/i.test(header)) throw invalid();
    const length = Number.parseInt(header, 16);
    finished = length === 0;
    if (finished) {
      position += 4;
      continue;
    }
    if (length < 4 || position + length > bytes.length) throw invalid();
    const line = bytes.subarray(position + 4, position + length).toString("utf8");
    position += length;
    if (!sawService) {
      if (line.trimEnd() !== "# service=git-upload-pack") throw invalid();
      sawService = true;
      continue;
    }
    const ref = /^([0-9a-f]{40}) ([^\u0000\n]+)/i.exec(line);
    if (ref && /^HEAD$|^refs\//.test(ref[2])) refs.set(ref[2], ref[1]);
  }
  if (!sawService || !finished) throw invalid();
  return refs;
}

function findAdvertisedCommit(refs: Map<string, string>, ref: string | null): string | undefined {
  if (ref === null) return refs.get("HEAD");
  if (commitPattern.test(ref)) return ref.toLowerCase();
  if (ref.startsWith("heads/")) return refs.get(`refs/${ref}`);
  if (ref.startsWith("tags/")) return refs.get(`refs/${ref}^{}`) ?? refs.get(`refs/${ref}`);
  return refs.get(`refs/heads/${ref}`) ?? refs.get(`refs/tags/${ref}^{}`) ?? refs.get(`refs/tags/${ref}`);
}

type DownloadedFile = { name: string; contents: string };

async function downloadRawFile(
  repository: string, directory: GitHubDirectory, remoteName: string, name: string, signal: AbortSignal,
  allowMissing: boolean,
): Promise<DownloadedFile | null> {
  const url = new URL(`${rawOrigin}/${repository}/${directory.commit}/${encodePath([...directory.directory, remoteName])}`);
  const response = await fetch(url, { signal, redirect: "error" });
  if (allowMissing && response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  await requireSuccess(response);
  const contents = await readBoundedText(response, maxConfigBytes, `Размер файла ${name} на GitHub не должен превышать 5 МиБ.`);
  return { name, contents };
}

async function listFromApi(repository: string, location: GitHubLocation, signal: AbortSignal) {
  const snapshot = await resolveDirectory(location, (ref) => resolveGitHubCommit(repository, ref, signal));
  const { commit, directory, filename } = snapshot;
  const suffix = directory.length ? `/${encodePath(directory)}` : "";
  const contentsUrl = new URL(`${apiOrigin}/repos/${repository}/contents${suffix}`);
  contentsUrl.searchParams.set("ref", commit);
  const listing = await gitHubRequest(contentsUrl, signal);
  await requireSuccess(listing);
  const directoryEntries = await readMetadata(listing);
  if (!Array.isArray(directoryEntries)) {
    throw new StorageError("По ссылке GitHub должна быть доступна папка конфигурации.");
  }

  const names = new Map<string, string>();
  for (const entry of directoryEntries) {
    if (!isRecord(entry) || entry.type !== "file" || typeof entry.name !== "string") continue;
    const name = getConfigFileName(entry.name);
    if (!name) continue;
    if (names.has(name)) throw new StorageError(`В папке GitHub найдено несколько файлов ${name}.`);
    if (typeof entry.size === "number" && entry.size > maxConfigBytes) {
      throw new StorageError(`Размер файла ${name} на GitHub не должен превышать 5 МиБ.`, 413);
    }
    names.set(name, entry.name);
  }
  if (filename && ![...names.values()].includes(filename)) {
    throw new StorageError("Указанный файл конфигурации не найден на GitHub.", 404);
  }
  return { snapshot, names };
}

async function fetchFromGit(repository: string, location: GitHubLocation, signal: AbortSignal) {
  const url = new URL(`https://github.com/${repository}/info/refs?service=git-upload-pack`);
  const response = await gitHubRequest(url, signal, "application/x-git-upload-pack-advertisement");
  await requireSuccess(response);
  const refs = parseGitAdvertisement(await readBoundedText(response, maxMetadataBytes, "GitHub вернул слишком большой список веток."));
  const snapshot = await resolveDirectory(location, async (ref) => findAdvertisedCommit(refs, ref));

  const remoteNames = new Set<string>(configFileNames.flatMap((name) => [name, name.toLowerCase()]));
  if (snapshot.filename) remoteNames.add(snapshot.filename);
  const files = await Promise.all([...remoteNames].map(async (remoteName) => {
    const name = getConfigFileName(remoteName) ?? remoteName;
    return { remoteName, file: await downloadRawFile(repository, snapshot, remoteName, name, signal, true) };
  }));
  if (snapshot.filename && !files.some(({ remoteName, file }) => remoteName === snapshot.filename && file)) {
    throw new StorageError("Указанный файл конфигурации не найден на GitHub.", 404);
  }
  const uploads = files.flatMap(({ file }) => file ? [file] : []);
  return { snapshot, uploads };
}

export async function fetchGitHubConfig(input: string): Promise<{
  sourceUrl: string;
  suggestedId: string;
  uploads: { name: string; contents: string }[];
}> {
  const location = parseGitHubLocation(input);
  const { owner, repo } = location;
  const controller = new AbortController();
  const timeout = AbortSignal.timeout(25_000);
  const signal = AbortSignal.any([controller.signal, timeout]);
  try {
    const repository = `${owner}/${repo}`;
    const listing = await listFromApi(repository, location, signal).catch((error) => {
      if (!(error instanceof StorageError) || error.status !== 429) throw error;
      return null;
    });
    const { snapshot, uploads } = listing
      ? {
        snapshot: listing.snapshot,
        uploads: (await Promise.all([...listing.names].map(([name, remoteName]) =>
          downloadRawFile(repository, listing.snapshot, remoteName, name, signal, false)))).filter((file) => file !== null),
      }
      : await fetchFromGit(repository, location, signal);
    if (!uploads.length) throw new StorageError("В папке GitHub нет поддерживаемых файлов конфигурации.");
    const { ref, directory, filename } = snapshot;

    const identifier = [repo, directory.at(-1)].filter(Boolean).join("-").toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 64);
    const suggestedId = !identifier || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(identifier)
      ? `github-${identifier || "config"}` : identifier;
    const exactFile = filename && filename !== getConfigFileName(filename) ? filename : undefined;
    const suffix = directory.length ? `/${encodePath(directory)}` : "";
    const sourceUrl = `https://github.com/${repository}${ref === null ? "" : `/${exactFile ? "blob" : "tree"}/${encodeURIComponent(ref)}${suffix}`}${exactFile ? `/${encodeURIComponent(exactFile)}` : ""}`;
    return { sourceUrl, suggestedId, uploads };
  } catch (error) {
    if (error instanceof StorageError) throw error;
    if (timeout.aborted) throw new StorageError("GitHub не ответил вовремя. Повторите попытку.", 504);
    throw new StorageError("Не удалось скачать конфигурацию с GitHub. Проверьте ссылку и подключение к сети.", 502);
  } finally {
    controller.abort();
  }
}
