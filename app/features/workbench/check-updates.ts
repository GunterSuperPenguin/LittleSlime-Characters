import parse from "semver/functions/parse.js";

const repository = "GunterSuperPenguin/LittleSlime-Characters";
export const releasesUrl = `https://github.com/${repository}/releases`;
const apiUrl = `https://api.github.com/repos/${repository}/releases`;

export type UpdateResult =
  | { status: "error" | "current"; message: string }
  | { status: "available"; message: string; releaseUrl: string; downloadUrl?: string };

function isRateLimited(response: Response) {
  return response.status === 429 || (
    response.status === 403 &&
    (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after"))
  );
}

function zipUrl(tag: string, assets: unknown) {
  if (!Array.isArray(assets)) return;
  const zips = assets.filter(
    (asset) => typeof asset?.name === "string" && /^[\w.-]+\.zip$/i.test(asset.name)
  );
  if (zips.length === 1) {
    return `${releasesUrl}/download/${encodeURIComponent(tag)}/${zips[0].name}`;
  }
}

export async function checkForUpdates(currentVersion: string, signal: AbortSignal): Promise<UpdateResult> {
  const current = parse(currentVersion);
  if (!current) {
    return { status: "error", message: "Не удалось определить текущую версию. Проверьте version.txt." };
  }

  let latest: { version: typeof current; prerelease: boolean; assets: unknown } | undefined;
  let hasPublished = false;
  try {
    for (let page = 1; ; page++) {
      const response = await fetch(`${apiUrl}?per_page=100&page=${page}`, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
        signal,
      });
      if (isRateLimited(response)) {
        return { status: "error", message: "Превышен лимит запросов к GitHub. Повторите попытку позже." };
      }
      if (!response.ok) {
        return { status: "error", message: `GitHub вернул ошибку ${response.status}. Повторите попытку позже.` };
      }
      const releases: unknown = await response.json();
      if (!Array.isArray(releases)) {
        return { status: "error", message: "Не удалось прочитать список версий с GitHub." };
      }
      for (const release of releases) {
        if (release?.draft) continue;
        hasPublished = true;
        const version = parse(release?.tag_name);
        if (version && (!latest || version.compare(latest.version) > 0)) {
          latest = {
            version,
            prerelease: release.prerelease === true || version.prerelease.length > 0,
            assets: release.assets,
          };
        }
      }
      if (!response.headers.get("link")?.includes('rel="next"')) break;
    }
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { status: "error", message: "Не удалось прочитать список версий с GitHub." };
    }
    return { status: "error", message: "Не удалось связаться с GitHub. Проверьте подключение и повторите попытку." };
  }

  if (!latest) {
    return {
      status: "error",
      message: hasPublished
        ? "Не удалось определить версии по тегам GitHub."
        : "На GitHub пока нет опубликованных версий.",
    };
  }
  if (latest.version.compare(current) <= 0) {
    return { status: "current", message: "Обновлений нет." };
  }
  const tag = latest.version.raw;
  return {
    status: "available",
    message: `Доступна ${latest.prerelease ? "предварительная " : ""}версия ${tag}.`,
    releaseUrl: `${releasesUrl}/tag/${encodeURIComponent(tag)}`,
    downloadUrl: zipUrl(tag, latest.assets),
  };
}
