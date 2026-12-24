import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  CustomSourceError,
  CustomSources,
  customCatalogId,
  customItemId,
  normalizeSource,
  parseCustomItemId,
  slugifySourceId,
} from "../src/customSources.js";
import { createAddon, type TorrentProvider } from "../src/server.js";
import type { ArchiveClient } from "../src/archive.js";

const LIST_HTML = `<!doctype html>
<html><head><title>Open Film Page</title><meta property="og:title" content="Open Film Page"></head>
<body>
  <article class="film">
    <a href="/film/one"><img src="/img/one.jpg" alt="One poster"></a>
    <h2><a href="/film/one">The First Film</a></h2>
    <p class="desc">A public-domain classic.</p>
    <span class="year">1935</span>
  </article>
  <article class="film">
    <a href="/film/two"><img data-src="/img/two.jpg" alt="Two poster"></a>
    <h3><a href="/film/two">The Second Film</a></h3>
    <p class="desc">A colour adventure.</p>
    <span class="year">1984</span>
  </article>
  <nav><a href="/about">About this site</a></nav>
</body></html>`;

const DETAIL_HTML = `<!doctype html>
<html><head>
  <meta property="og:title" content="The First Film">
  <meta property="og:description" content="Full description of the first film.">
  <meta property="og:image" content="/img/one-big.jpg">
</head><body>
  <h1>The First Film</h1>
  <video controls><source src="/media/one-1080p.mp4" type="video/mp4"></video>
  <a class="dl" href="https://cdn.example/one-480p.mp4">Download 480p</a>
  <a class="other" href="/about">About</a>
  <script>window.file = "https:\\/\\/cdn.example\\/one-720p.mp4";</script>
</body></html>`;

const SINGLE_HTML = `<!doctype html>
<html><head>
  <meta property="og:title" content="Lone Open Film">
  <meta property="og:description" content="A single page film.">
  <meta property="og:image" content="https://images.example/lone.jpg">
</head><body><h1>Lone Open Film</h1><a href="/media/lone.mp4">Watch</a></body></html>`;

const RECIPE = {
  id: "openfilms",
  name: "Open Films",
  url: "http://pages.test/films?q={search}&page={page}",
  itemSelector: "article.film",
  titleSelector: "h2 a, h3 a",
  linkSelector: "h2 a, h3 a",
  posterSelector: "img",
  descriptionSelector: ".desc",
  yearSelector: ".year",
};

interface Call {
  url: string;
  init?: RequestInit;
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

function fakePages(calls: Call[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    if (url.startsWith("http://pages.test/films")) return htmlResponse(LIST_HTML);
    if (url === "http://pages.test/film/one") return htmlResponse(DETAIL_HTML);
    if (url === "http://pages.test/film/two") return htmlResponse(DETAIL_HTML.replace(/The First Film/g, "The Second Film"));
    if (url === "http://pages.test/lone") return htmlResponse(SINGLE_HTML);
    return htmlResponse("not found", 404);
  }) as typeof fetch;
}

function tempFile(): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "kinora-sources-test-"));
  return { dir, file: join(dir, "sources.json") };
}

describe("custom source recipes", () => {
  it("tidies ids and walks source ids back and forth", () => {
    assert.equal(slugifySourceId("Svenska Öppna Filmer 2"), "svenska-oppna-filmer-2");
    assert.equal(slugifySourceId("!!!"), "page");
    const id = customItemId("openfilms", "http://pages.test/film/one?x=1");
    assert.ok(id.startsWith("cs:openfilms:"));
    assert.deepEqual(parseCustomItemId(id), { sourceId: "openfilms", pageUrl: "http://pages.test/film/one?x=1" });
    assert.equal(parseCustomItemId("ia:sample"), null);
    assert.equal(parseCustomItemId("cs:openfilms:"), null);
    assert.equal(customCatalogId("openfilms"), "custom-openfilms");
  });

  it("validates the recipe and explains what is wrong", () => {
    const source = normalizeSource({ name: "My page", url: "https://example.org/films?q={search}" });
    assert.equal(source.id, "my-page");
    assert.equal(source.type, "movie");

    assert.throws(() => normalizeSource({ name: "x", url: "ftp://example.org/a" }), /http/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://user:pw@example.org/a" }), /user name or password/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://example.org/{other}" }), /unknown placeholder/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://{search}.example.org/films" }), /path or query/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://example.org", itemSelector: "div[" }), /valid CSS selector/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://example.org", streamRegex: "(" }), /valid regular expression/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://example.org", type: "series" }), /movie/);
    assert.throws(() => normalizeSource({ name: "x", url: "https://example.org", id: "Bad ID" }), /lowercase/);
    assert.throws(() => normalizeSource({ name: "", url: "https://example.org" }), /name/);
  });

  it("saves, updates and removes sources in a JSON file", () => {
    const { dir, file } = tempFile();
    try {
      const store = new CustomSources({ filePath: file });
      assert.deepEqual(store.list(), []);
      const first = store.add({ name: "Open Films", url: "https://example.org/films" });
      assert.equal(first.id, "open-films");
      const second = store.add({ name: "Open Films", url: "https://example.org/more" });
      assert.equal(second.id, "open-films-2");
      assert.throws(() => store.add({ id: "open-films", name: "Dupe", url: "https://example.org" }), (e: unknown) => e instanceof CustomSourceError && e.code === "conflict");
      store.update("open-films", { ...RECIPE, id: "ignored", name: "Renamed" });
      assert.equal(store.get("open-films")?.name, "Renamed");
      assert.equal(store.remove("open-films-2"), true);
      assert.equal(store.remove("missing"), false);

      const raw = JSON.parse(readFileSync(file, "utf8")) as { sources: Array<{ id: string }> };
      assert.deepEqual(raw.sources.map((s) => s.id), ["open-films"]);
      const reloaded = new CustomSources({ filePath: file });
      assert.equal(reloaded.get("open-films")?.name, "Renamed");
      assert.equal(reloaded.get("open-films")?.itemSelector, "article.film");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ignores a broken sources file instead of crashing", () => {
    const { dir, file } = tempFile();
    try {
      writeFileSync(file, "{ not json", "utf8");
      const store = new CustomSources({ filePath: file });
      assert.deepEqual(store.list(), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("scrapes list pages into catalog previews and filters by search", async () => {
    const calls: Call[] = [];
    const sources = new CustomSources({ fetch: fakePages(calls), cacheTtlMs: 0 });
    sources.add(RECIPE);
    const page = await sources.catalog("openfilms", { rows: 24 });
    assert.equal(page.metas.length, 2);
    const first = page.metas[0]!;
    assert.equal(first.name, "The First Film");
    assert.equal(first.releaseInfo, "1935");
    assert.equal(first.description, "A public-domain classic.");
    assert.equal(first.poster, "http://pages.test/img/one.jpg");
    assert.equal(page.metas[1]!.poster, "http://pages.test/img/two.jpg");
    assert.match(first.id, /^cs:openfilms:/);
    assert.match(calls[0]!.url, /q=&page=1$/);

    // With {search} in the URL the search goes to the site.
    const searched = await sources.catalog("openfilms", { search: "second film" });
    assert.equal(searched.metas.length, 2);
    assert.match(calls.at(-1)!.url, /q=second%20film/);

    // A local search filter is used when the URL has no {search}.
    const local = new CustomSources({ fetch: fakePages(), cacheTtlMs: 0 });
    local.add({ ...RECIPE, url: "http://pages.test/films" });
    const filtered = await local.catalog("openfilms", { search: "colour" });
    assert.deepEqual(filtered.metas.map((m) => m.name), ["The Second Film"]);
    const skipped = await local.catalog("openfilms", { skip: 1, rows: 1 });
    assert.deepEqual(skipped.metas.map((m) => m.name), ["The Second Film"]);
  });

  it("treats a page without itemSelector as one item", async () => {
    const sources = new CustomSources({ fetch: fakePages(), cacheTtlMs: 0 });
    sources.add({ id: "lone", name: "Lone page", url: "http://pages.test/lone" });
    const page = await sources.catalog("lone");
    assert.equal(page.metas.length, 1);
    assert.equal(page.metas[0]!.name, "Lone Open Film");
    assert.equal(page.metas[0]!.description, "A single page film.");
    assert.equal(page.metas[0]!.poster, "https://images.example/lone.jpg");
    assert.equal((await sources.catalog("lone", { skip: 1 })).metas.length, 0);
  });

  it("scrapes metadata and streams from an item page", async () => {
    const sources = new CustomSources({ fetch: fakePages(), cacheTtlMs: 0 });
    sources.add({ ...RECIPE, streamSelector: "a.dl", streamAttribute: "href" });
    const itemId = customItemId("openfilms", "http://pages.test/film/one");
    const meta = await sources.metaForItem(itemId);
    assert.equal(meta.meta.name, "The First Film");
    assert.equal(meta.meta.description, "Full description of the first film.");
    assert.equal(meta.meta.poster, "http://pages.test/img/one-big.jpg");
    assert.equal(meta.meta.externalUrl, "http://pages.test/film/one");
    assert.deepEqual(meta.meta["x-kinora"], { sourceName: "Open Films", pageUrl: "http://pages.test/film/one" });

    const picked = await sources.streamsForItem(itemId);
    assert.equal(picked.streams.length, 1);
    assert.equal(picked.streams[0]!.url, "https://cdn.example/one-480p.mp4");
    assert.equal(picked.streams[0]!["x-kinora"].kind, "direct");
    assert.equal(picked.streams[0]!["x-kinora"].quality, "480p");
    assert.equal(picked.streams[0]!["x-kinora"].filename, "one-480p.mp4");
    assert.equal(picked.streams[0]!["x-kinora"].sourceName, "Open Films");
  });

  it("finds streams with the default scan or with a regex", async () => {
    const defaults = new CustomSources({ fetch: fakePages(), cacheTtlMs: 0 });
    defaults.add(RECIPE);
    const itemId = customItemId("openfilms", "http://pages.test/film/one");
    const found = await defaults.streamsForItem(itemId);
    assert.deepEqual(found.streams.map((s) => s.url).sort(), [
      "http://pages.test/media/one-1080p.mp4",
      "https://cdn.example/one-480p.mp4",
      "https://cdn.example/one-720p.mp4",
    ]);
    assert.deepEqual(found.streams.map((s) => s["x-kinora"].quality).sort(), ["1080p", "480p", "720p"]);

    // A regex over the HTML finds links in scripts, including escaped slashes.
    const custom = new CustomSources({
      fetch: (async () => htmlResponse(`<html><body><script>var a="https://media.example/film_720p.mp4";var b="https:\\/\\/media.example\\/film_1080p.mp4";</script></body></html>`)) as typeof fetch,
      cacheTtlMs: 0,
    });
    custom.add({ id: "js", name: "JS page", url: "https://media.example/page", streamRegex: "https:\\\\?/\\\\?/[^\"']+?\\.mp4" });
    const jsStreams = await custom.streamsForItem(customItemId("js", "https://media.example/page"));
    assert.deepEqual(jsStreams.streams.map((s) => s.url).sort(), ["https://media.example/film_1080p.mp4", "https://media.example/film_720p.mp4"]);
  });

  it("refuses item URLs from another site", async () => {
    const sources = new CustomSources({ fetch: fakePages(), cacheTtlMs: 0 });
    sources.add(RECIPE);
    const foreign = customItemId("openfilms", "http://other.test/film/one");
    await assert.rejects(() => sources.metaForItem(foreign), (e: unknown) => e instanceof CustomSourceError && e.code === "invalid");
    await assert.rejects(() => sources.streamsForItem(foreign), (e: unknown) => e instanceof CustomSourceError && e.code === "invalid");
    const missing = customItemId("nope", "http://pages.test/film/one");
    await assert.rejects(() => sources.metaForItem(missing), (e: unknown) => e instanceof CustomSourceError && e.code === "not_found");
  });

  it("previews a recipe before it is saved", async () => {
    const sources = new CustomSources({ fetch: fakePages(), cacheTtlMs: 0 });
    const preview = await sources.preview(RECIPE);
    assert.equal(preview.source.id, "openfilms");
    assert.equal(preview.items.length, 2);
    assert.equal(preview.items[0]!.name, "The First Film");
    // No stream rules: the default scan checks the first item too.
    assert.equal(preview.streams.length, 3);
    assert.equal(sources.list().length, 0);
  });
});

describe("custom source HTTP API", () => {
  const fakeEngine: TorrentProvider = {
    async listFiles() {
      return [];
    },
    async open() {
      throw new Error("not used");
    },
    activeTorrents: 0,
    async destroy() {},
  };
  let dir = "";
  let sourcesFile = "";
  let sources: CustomSources;
  let addon: ReturnType<typeof createAddon>;

  before(async () => {
    const temp = tempFile();
    dir = temp.dir;
    sourcesFile = temp.file;
    sources = new CustomSources({ filePath: sourcesFile, fetch: fakePages(), cacheTtlMs: 0 });
    addon = createAddon({
      host: "127.0.0.1",
      port: 0,
      cacheDir: join(dir, "cache"),
      sourcesFile,
      customSources: sources,
      archive: { metadata: async () => { throw new Error("archive not used"); } } as unknown as ArchiveClient,
      engine: fakeEngine,
      torrentSites: false,
    });
    await addon.listen();
  });

  after(async () => {
    await addon.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("adds, lists, previews, updates and deletes a source over HTTP", async () => {
    const empty = (await (await fetch(`${addon.url}/sources`)).json()) as { sources: unknown[] };
    assert.deepEqual(empty.sources, []);

    const preview = await fetch(`${addon.url}/sources/preview`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(RECIPE),
    });
    assert.equal(preview.status, 200);
    const previewBody = (await preview.json()) as { items: Array<{ name: string }>; streams: unknown[] };
    assert.equal(previewBody.items[0]!.name, "The First Film");
    assert.equal(previewBody.streams.length, 3);

    const added = await fetch(`${addon.url}/sources`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(RECIPE),
    });
    assert.equal(added.status, 201);
    const addedBody = (await added.json()) as { source: { id: string } };
    assert.equal(addedBody.source.id, "openfilms");

    const conflict = await fetch(`${addon.url}/sources`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(RECIPE),
    });
    assert.equal(conflict.status, 409);

    const invalid = await fetch(`${addon.url}/sources`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Bad", url: "javascript:alert(1)" }),
    });
    assert.equal(invalid.status, 400);
    assert.match(((await invalid.json()) as { error: string }).error, /http/);

    const list = (await (await fetch(`${addon.url}/sources`)).json()) as { sources: Array<{ id: string; name: string }> };
    assert.deepEqual(list.sources.map((s) => s.id), ["openfilms"]);

    const manifest = (await (await fetch(`${addon.url}/manifest.json`)).json()) as {
      catalogs: Array<{ id: string; type: string; name: string }>;
      idPrefixes: string[];
      resources: Array<string | { name: string; idPrefixes?: string[] }>;
    };
    assert.ok(manifest.catalogs.some((c) => c.id === "custom-openfilms" && c.name === "Open Films"));
    assert.deepEqual(manifest.idPrefixes, ["ia:", "cs:", "tt"]);
    assert.ok(manifest.resources.some((r) => typeof r === "object" && r.name === "stream" && r.idPrefixes?.includes("cs:")));

    const catalog = (await (await fetch(`${addon.url}/catalog/movie/custom-openfilms.json`)).json()) as {
      metas: Array<{ id: string; name: string }>;
    };
    assert.equal(catalog.metas.length, 2);
    assert.equal(catalog.metas[0]!.name, "The First Film");

    const itemId = catalog.metas[0]!.id;
    const encoded = encodeURIComponent(itemId);
    const meta = (await (await fetch(`${addon.url}/meta/movie/${encoded}.json`)).json()) as {
      meta: { name: string; "x-kinora": { sourceName: string } };
    };
    assert.equal(meta.meta.name, "The First Film");
    assert.equal(meta.meta["x-kinora"].sourceName, "Open Films");

    const streams = (await (await fetch(`${addon.url}/stream/movie/${encoded}.json`)).json()) as {
      streams: Array<{ url: string; "x-kinora": { kind: string } }>;
    };
    assert.equal(streams.streams.length, 3);
    assert.ok(streams.streams.every((s) => s["x-kinora"].kind === "direct"));

    const put = await fetch(`${addon.url}/sources/openfilms`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...RECIPE, name: "Renamed Films" }),
    });
    assert.equal(put.status, 200);
    assert.equal(((await put.json()) as { source: { name: string } }).source.name, "Renamed Films");

    const removed = await fetch(`${addon.url}/sources/openfilms`, { method: "DELETE" });
    assert.equal(removed.status, 200);
    assert.equal((await fetch(`${addon.url}/sources/nope`, { method: "DELETE" })).status, 404);
    assert.equal((await fetch(`${addon.url}/sources`)).status, 200);
  });

  it("keeps Stremio routes read-only and allows CORS preflight for the API", async () => {
    assert.equal((await fetch(`${addon.url}/manifest.json`, { method: "POST" })).status, 405);
    const options = await fetch(`${addon.url}/sources`, { method: "OPTIONS" });
    assert.equal(options.status, 204);
    assert.match(options.headers.get("access-control-allow-methods") ?? "", /PUT/);
    const malformed = await fetch(`${addon.url}/sources`, { method: "POST", body: "{nope" });
    assert.equal(malformed.status, 400);
    const fromKinora = await fetch(`${addon.url}/sources`, { headers: { Origin: "http://localhost:1420" } });
    assert.equal(fromKinora.status, 200);
    const fromTauri = await fetch(`${addon.url}/sources`, { headers: { Origin: "tauri://localhost" } });
    assert.equal(fromTauri.status, 200);
    const fromElsewhere = await fetch(`${addon.url}/sources`, { headers: { Origin: "https://evil.example" } });
    assert.equal(fromElsewhere.status, 403);
    assert.equal(fromElsewhere.headers.get("access-control-allow-origin"), null);
    const preflight = await fetch(`${addon.url}/sources`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
    assert.equal(preflight.status, 403);
  });
});
