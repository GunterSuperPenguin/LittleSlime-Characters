import assert from "node:assert/strict";
import { after, test } from "node:test";
import { MantineProvider } from "@mantine/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
after(() => vite.close());

const { checkForUpdates } = await vite.ssrLoadModule("/app/features/workbench/check-updates.ts");
const { AppUpdates } = await vite.ssrLoadModule("/app/features/workbench/app-updates.tsx");
const releases = "https://github.com/GunterSuperPenguin/LittleSlime-Characters/releases";
const api = "https://api.github.com/repos/GunterSuperPenguin/LittleSlime-Characters/releases";
const signal = new AbortController().signal;

test("Settings starts with a manual check and a disabled update button", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected check"));
  const html = renderToStaticMarkup(
    createElement(MantineProvider, null, createElement(AppUpdates, { version: "0.0.3" })),
  );
  assert.equal(fetch.mock.callCount(), 0);
  const buttons = html.match(/<button\b.*?<\/button>/gs);
  assert.match(buttons[0], />Проверить обновления</);
  assert.doesNotMatch(buttons[0], / disabled/);
  assert.match(buttons[1], />Обновить</);
  assert.match(buttons[1], / disabled/);
});

test("checks all pages for the highest release, including numbered prereleases", async (t) => {
  const pages = [
    Response.json([
      { tag_name: "v1.9.9" },
      { tag_name: "v1.10.0-rc.2", prerelease: true },
      { tag_name: "v2.0.0", draft: true },
      { tag_name: "nightly" },
    ], { headers: { Link: `<${api}?per_page=100&page=2>; rel="next"` } }),
    Response.json([{
      tag_name: "v1.10.0-rc.10",
      prerelease: true,
      assets: [{ name: "LittleSlime.zip" }, { name: "checksums.txt" }],
    }]),
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => pages.shift());
  const result = await checkForUpdates("1.10.0-rc.9", signal);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: args }) => args[0]), [
    `${api}?per_page=100&page=1`, `${api}?per_page=100&page=2`,
  ]);
  assert.equal(result.status, "available");
  assert.equal(result.releaseUrl, `${releases}/tag/v1.10.0-rc.10`);
  assert.equal(result.downloadUrl, `${releases}/download/v1.10.0-rc.10/LittleSlime.zip`);
});

test("includes numeric tags marked as prereleases and falls back to the exact release page", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json([
    { tag_name: "0.0.3", prerelease: true },
    { tag_name: "0.0.1" },
  ]));
  const result = await checkForUpdates("0.0.1", signal);
  assert.equal(result.status, "available");
  assert.match(result.message, /предварительная/);
  assert.equal(result.releaseUrl, `${releases}/tag/0.0.3`);
  assert.equal(result.downloadUrl, undefined);
  assert.equal((await checkForUpdates("0.0.3", signal)).status, "current");
});

test("stable wins over its prereleases, and equal or older versions cannot update", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json([
    { tag_name: "v1.0.0-beta.1" }, { tag_name: "1.0.0" },
  ]));
  assert.equal((await checkForUpdates("1.0.0-rc.1", signal)).releaseUrl, `${releases}/tag/1.0.0`);
  for (const version of ["1.0.0", "v1.0.0+build.2", "1.0.1"]) {
    assert.equal((await checkForUpdates(version, signal)).status, "current");
  }
});

test("invalid local versions do not initiate network requests", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected check"));
  assert.equal((await checkForUpdates("unknown", signal)).status, "error");
  assert.equal(fetch.mock.callCount(), 0);
});

test("unusable releases, malformed responses, network errors and rate limits fail closed", async (t) => {
  const responses = [
    Response.json([]),
    Response.json([{ tag_name: "bad" }, null]),
    Response.json({}),
    new Response("not JSON"),
    new Response(null, { status: 503 }),
    new Error("offline"),
    new Response(null, { status: 403, headers: { "X-RateLimit-Remaining": "0" } }),
    new Response(null, { status: 429 }),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  while (responses.length) {
    const response = responses[0];
    const result = await checkForUpdates("0.0.1", signal);
    assert.equal(result.status, "error");
    if ([403, 429].includes(response.status)) assert.match(result.message, /лимит/);
  }
});

test("a failure on a later page prevents a partial update recommendation", async (t) => {
  const firstPage = Response.json([{ tag_name: "2.0.0" }], {
    headers: { Link: `<${api}?per_page=100&page=2>; rel="next"` },
  });
  t.mock.method(globalThis, "fetch", async (url) =>
    url.endsWith("page=1") ? firstPage : new Response(null, { status: 429 }),
  );
  const result = await checkForUpdates("1.0.0", signal);
  assert.equal(result.status, "error");
  assert.match(result.message, /лимит/);
});
