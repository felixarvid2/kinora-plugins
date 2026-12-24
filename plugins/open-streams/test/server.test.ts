import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";
import { ArchiveClient, type ArchiveMetadata } from "../src/archive.js";
import { CURATED_FILMS, CURATED_SERIES } from "../src/curated.js";
import { createAddon, parseRange, type TorrentProvider } from "../src/server.js";
import { TorrentError, type OpenedTorrentFile } from "../src/torrent.js";

const FILE_SIZE = 100_000;
const FILE_BYTES = Buffer.alloc(FILE_SIZE);
for (let i = 0; i < FILE_SIZE; i++) FILE_BYTES[i] = i % 251;

const OPEN_META: ArchiveMetadata = {
  metadata: {
    identifier: "sample",
    title: "A Sample Film",
    description: "<p>A <b>sample</b> film &amp; more.</p>",
    mediatype: "movies",
    licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/",
    collection: ["feature_films", "publicdomain"],
    year: "1935",
    creator: "The Sample Studio",
  },
  files: [
    { name: "sample.mp4", format: "h.264", size: String(FILE_SIZE), height: "480", width: "640" },
    { name: "sample_archive.torrent", format: "Archive BitTorrent", size: "3000" },
  ],
};

const CLOSED_META: ArchiveMetadata = {
  ...OPEN_META,
  metadata: { ...OPEN_META.metadata, licenseurl: "https://example.com/all-rights-reserved" },
};

const SERIES_META: ArchiveMetadata = {
  metadata: {
    identifier: "pioneer-one",
    title: "Pioneer One",
    description: "A public-domain style open series for tests.",
    mediatype: "movies",
    licenseurl: "https://creativecommons.org/licenses/by-nd/4.0/",
    collection: ["opensource_movies", "community"],
  },
  files: [
    { name: "season 1/Pioneer One S01E01.mp4", format: "h.264", size: String(FILE_SIZE), height: "480" },
    { name: "season 1/Pioneer One S01E01.ogv", format: "Ogg Video", size: "90000", height: "300" },
    { name: "season 1/Pioneer One S01E02.mp4", format: "h.264", size: String(FILE_SIZE), height: "480" },
    { name: "season 1/Pioneer One S01E02.ogv", format: "Ogg Video", size: "90000", height: "300" },
    { name: "Pioneer One_archive.torrent", format: "Archive BitTorrent", size: "3000" },
  ],
};

interface FakeFile {
  path: string;
  length: number;
  name: string;
}

function curatedFilmMeta(identifier: string): ArchiveMetadata | null {
  const film = CURATED_FILMS.find((f) => f.identifier === identifier);
  if (!film) return null;
  const isFourK = identifier === "youtube-aqz-KE-bpKQ";
  const stem = isFourK ? "Big Buck Bunny 4K" : `Open Film ${identifier}`;
  const files = [
    ...(isFourK
      ? [{ name: "aqz-KE-bpKQ.mkv", format: "Matroska", size: "1494000000", height: "2160" }]
      : [{ name: `${identifier}-1080p.mp4`, format: "h.264", size: "210000000", height: "1080" }]),
    { name: `${identifier}-sd.mp4`, format: "h.264", size: "61000000", height: "480" },
    { name: `${identifier}_archive.torrent`, format: "Archive BitTorrent", size: "3000" },
  ];
  return {
    metadata: {
      identifier,
      title: stem,
      description: `An openly licensed film (${identifier}).`,
      mediatype: "movies",
      licenseurl: "https://creativecommons.org/licenses/by/4.0/",
      collection: ["opensource_movies"],
      year: String(film.year ?? 2020),
    },
    files,
  };
}

function metaFor(id: string): ArchiveMetadata | null {
  if (id === "sample") return OPEN_META;
  if (id === "closed") return CLOSED_META;
  if (id === "pioneer-one") return SERIES_META;
  const film = curatedFilmMeta(id);
  if (film) return film;
  if (CURATED_SERIES.some((s) => s.identifier === id)) {
    return {
      metadata: {
        identifier: id,
        title: id,
        mediatype: "movies",
        licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/",
        collection: ["classic_tv"],
      },
      files: [{ name: `${id}_archive.torrent`, format: "Archive BitTorrent", size: "3000" }],
    };
  }
  return null;
}

function torrentFilesFor(identifier: string): FakeFile[] {
  if (identifier === "sample") {
    return [
      { index: 0, path: "sample/sample.mp4", length: FILE_SIZE, name: "sample.mp4" } as FakeFile & { index: number },
      { index: 1, path: "sample/sample.srt", length: 100, name: "sample.srt" } as FakeFile & { index: number },
    ];
  }
  if (identifier === "pioneer-one") {
    return SERIES_META.files
      .filter((f) => /\.(mp4|ogv)$/.test(f.name))
      .map((f, index) => ({ index, path: f.name, length: Number(f.size ?? 0), name: f.name.split("/").pop()! })) as Array<FakeFile & { index: number }>;
  }
  const film = curatedFilmMeta(identifier);
  if (film) {
    return film.files
      .filter((f) => !f.name.endsWith(".torrent"))
      .map((f, index) => ({ index, path: f.name, length: Number(f.size ?? 0), name: f.name })) as Array<FakeFile & { index: number }>;
  }
  return [];
}

function streamSlice(start: number, end: number): NodeJS.ReadableStream {
  return Readable.from([FILE_BYTES.subarray(start, end + 1)]);
}

const fakeEngine: TorrentProvider = {
  async listFiles(identifier) {
    return torrentFilesFor(identifier).map((f, index) => ({ index, path: f.path, length: f.length }));
  },
  async open(identifier, fileIndex): Promise<OpenedTorrentFile> {
    const files = torrentFilesFor(identifier);
    const file = files[fileIndex];
    if (!file || !/\.(mp4|mkv)$/.test(file.path)) throw new TorrentError("the torrent has no such file", "not_found");
    return {
      file: undefined as never,
      size: FILE_SIZE,
      name: file.name,
      infoHash: "0123456789abcdef0123456789abcdef01234567",
      createReadStream: (start, end) => streamSlice(start, end),
    };
  },
  activeTorrents: 0,
  async destroy() {},
};

let upstream: Server;
let upstreamUrl = "";
let addon: ReturnType<typeof createAddon>;
let searchQuery = "";
let testDir = "";

before(async () => {
  upstream = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://upstream");
    if (url.pathname === "/advancedsearch.php") {
      const q = url.searchParams.get("q") ?? "";
      res.writeHead(200, { "content-type": "application/json" });
      if (q.startsWith("identifier:(")) {
        const ids = [...q.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
        res.end(
          JSON.stringify({
            response: {
              numFound: ids.length,
              docs: ids.map((identifier, index) => ({ identifier, downloads: 1000 - index * 10 })),
            },
          }),
        );
        return;
      }
      searchQuery = q;
      res.end(
        JSON.stringify({
          response: {
            numFound: 1,
            docs: [
              {
                identifier: "sample",
                title: "A Sample Film",
                description: "<p>A <b>sample</b> film &amp; more.</p>",
                year: 1935,
                licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/",
                collection: ["feature_films"],
              },
            ],
          },
        }),
      );
      return;
    }
    if (url.pathname.startsWith("/metadata/")) {
      const id = decodeURIComponent(url.pathname.slice("/metadata/".length));
      const meta = metaFor(id);
      if (meta) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(meta));
      } else {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
      }
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
  const address = upstream.address();
  if (!address || typeof address !== "object") throw new Error("upstream did not bind");
  upstreamUrl = `http://127.0.0.1:${address.port}`;
  testDir = mkdtempSync(join(tmpdir(), "kinora-open-streams-test-"));
  addon = createAddon({
    cinemaFetch: async () => Response.json({ metas: [] }),
    host: "127.0.0.1",
    port: 0,
    cacheDir: "/tmp/kinora-open-streams-test-unused",
    sourcesFile: join(testDir, "sources.json"),
    archive: new ArchiveClient({ baseUrl: upstreamUrl }),
    engine: fakeEngine,
    torrentSites: false,
  });
  await addon.listen();
});

after(async () => {
  await addon.close();
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
  rmSync(testDir, { recursive: true, force: true });
});

describe("parseRange", () => {
  it("handles closed, open and suffix ranges", () => {
    assert.deepEqual(parseRange("bytes=0-99", 1000), { start: 0, end: 99, partial: true });
    assert.deepEqual(parseRange("bytes=900-", 1000), { start: 900, end: 999, partial: true });
    assert.deepEqual(parseRange("bytes=-100", 1000), { start: 900, end: 999, partial: true });
    assert.deepEqual(parseRange("bytes=0-99999", 1000), { start: 0, end: 999, partial: true });
  });

  it("treats a missing header as the whole file", () => {
    assert.deepEqual(parseRange(undefined, 1000), { start: 0, end: 999, partial: false });
  });

  it("rejects nonsense and unsatisfiable ranges", () => {
    assert.equal(parseRange("bytes=1000-", 1000), null);
    assert.equal(parseRange("bytes=20-10", 1000), null);
    assert.equal(parseRange("bytes=0-1,5-6", 1000), null);
    assert.equal(parseRange("items=0-5", 1000), null);
    assert.equal(parseRange("bytes=-0", 1000), null);
    assert.equal(parseRange("bytes=0-0", 0), null);
  });
});

describe("Open Streams add-on HTTP", () => {
  it("serves a Stremio manifest with movie and series catalogs and CORS", async () => {
    const res = await fetch(`${addon.url}/manifest.json`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const body = (await res.json()) as {
      id: string;
      resources: unknown[];
      types: string[];
      catalogs: Array<{ id: string; type: string; extra: unknown[] }>;
      idPrefixes: string[];
    };
    assert.equal(body.id, "org.kinora.open-streams");
    assert.ok(body.resources.includes("catalog"));
    assert.deepEqual(body.types, ["movie", "series"]);
    assert.deepEqual(
      body.catalogs.map((c) => `${c.type}:${c.id}`),
      ["movie:cinema-movies", "series:cinema-series", "movie:movies-popular", "movie:movies-newest", "series:series-popular", "series:series-newest"],
    );
    assert.deepEqual(body.idPrefixes, ["ia:", "tt"]);
  });

  it("answers catalog searches with previews and passes the search and policies upstream", async () => {
    const res = await fetch(`${addon.url}/catalog/movie/movies-popular/search=sample%20film&skip=24.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { metas: Array<{ id: string; type: string; name: string; description: string; releaseInfo: string; poster: string }> };
    assert.equal(body.metas.length, 1);
    assert.equal(body.metas[0]!.id, "ia:sample");
    assert.equal(body.metas[0]!.type, "movie");
    assert.equal(body.metas[0]!.name, "A Sample Film");
    assert.equal(body.metas[0]!.description, "A sample film & more.");
    assert.equal(body.metas[0]!.releaseInfo, "1935");
    assert.match(searchQuery, /title:\(sample\* AND film\*\)/);
    assert.match(searchQuery, /licenseurl:\*creativecommons\*/);
    assert.match(searchQuery, /youtube-aqz-KE-bpKQ/);
  });

  it("lists Newest Movies from verified open films, newest first", async () => {
    const res = await fetch(`${addon.url}/catalog/movie/movies-newest.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { metas: Array<{ id: string; type: string; name: string; releaseInfo: string }> };
    assert.equal(body.metas.length, CURATED_FILMS.length);
    assert.equal(body.metas[0]!.name, "Open Film wing-it");
    assert.equal(body.metas[0]!.releaseInfo, "2023");
    assert.equal(body.metas[0]!.type, "movie");
    const filtered = (await (await fetch(`${addon.url}/catalog/movie/movies-newest/search=buck%20bunny.json`)).json()) as {
      metas: Array<{ id: string; name: string }>;
    };
    assert.ok(filtered.metas.some((m) => m.id === "ia:youtube-aqz-KE-bpKQ"));
  });

  it("lists Popular and Newest Series from the verified series list", async () => {
    const popular = (await (await fetch(`${addon.url}/catalog/series/series-popular.json`)).json()) as {
      metas: Array<{ id: string; type: string; name: string; releaseInfo: string }>;
    };
    assert.equal(popular.metas.length, CURATED_SERIES.length);
    assert.equal(popular.metas[0]!.id, "ia:pioneer-one");
    assert.equal(popular.metas[0]!.type, "series");
    assert.equal(popular.metas[0]!.name, "Pioneer One");
    assert.equal(popular.metas[0]!.releaseInfo, "2010");
    const newest = (await (await fetch(`${addon.url}/catalog/series/series-newest.json`)).json()) as {
      metas: Array<{ id: string; releaseInfo: string }>;
    };
    assert.equal(newest.metas[0]!.releaseInfo, "2010");
    assert.equal(newest.metas.at(-1)!.releaseInfo, "1949");
  });

  it("answers meta requests and reports missing items", async () => {
    const res = await fetch(`${addon.url}/meta/movie/ia:sample.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { meta: { id: string; name: string; description: string; credits: string; type: string } };
    assert.equal(body.meta.id, "ia:sample");
    assert.equal(body.meta.name, "A Sample Film");
    assert.equal(body.meta.description, "A sample film & more.");
    assert.equal(body.meta.credits, "The Sample Studio");
    assert.equal(body.meta.type, "movie");
    assert.equal((await fetch(`${addon.url}/meta/movie/ia:doesnotexist.json`)).status, 404);
  });

  it("returns torrent streams before direct HTTPS streams, with kinora metadata", async () => {
    const res = await fetch(`${addon.url}/stream/movie/ia:sample.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { streams: Array<{ url: string; name: string; "x-kinora": { kind: string; quality: string } }> };
    assert.equal(body.streams.length, 2);
    assert.equal(body.streams[0]!.url, `${addon.url}/torrent/sample/0`);
    assert.equal(body.streams[0]!["x-kinora"].kind, "torrent");
    assert.equal(body.streams[0]!["x-kinora"].quality, "480p");
    assert.equal(body.streams[1]!.url, "https://archive.org/download/sample/sample.mp4");
    assert.equal(body.streams[1]!["x-kinora"].kind, "direct");
  });

  it("offers 4K and lower qualities for a 4K open film", async () => {
    const res = await fetch(`${addon.url}/stream/movie/ia:youtube-aqz-KE-bpKQ.json`);
    const body = (await res.json()) as { streams: Array<{ url: string; "x-kinora": { kind: string; quality: string; filename: string } }> };
    assert.equal(body.streams[0]!["x-kinora"].quality, "4K");
    assert.equal(body.streams[0]!["x-kinora"].filename, "aqz-KE-bpKQ.mkv");
    assert.ok(body.streams.some((s) => s["x-kinora"].quality === "480p"));
  });

  it("exposes a series with its episodes and streams only the chosen episode", async () => {
    const meta = (await (await fetch(`${addon.url}/meta/series/ia:pioneer-one.json`)).json()) as {
      meta: { type: string; name: string; videos: Array<{ id: string; title: string; season: number; episode: number }> };
    };
    assert.equal(meta.meta.type, "series");
    assert.equal(meta.meta.name, "Pioneer One");
    assert.equal(meta.meta.videos.length, 2);
    assert.deepEqual(meta.meta.videos[0], {
      id: "ia:pioneer-one:1:1",
      title: "Episode 1",
      season: 1,
      episode: 1,
      overview: "S01E01 · 480p",
    });

    const first = (await (await fetch(`${addon.url}/stream/series/ia:pioneer-one:1:1.json`)).json()) as {
      streams: Array<{ url: string; "x-kinora": { kind: string; filename: string; quality: string } }>;
    };
    assert.equal(first.streams.length, 2);
    assert.equal(first.streams[0]!.url, `${addon.url}/torrent/pioneer-one/0`);
    assert.equal(first.streams[0]!["x-kinora"].filename, "Pioneer One S01E01.mp4");
    assert.equal(first.streams[0]!["x-kinora"].quality, "480p");
    assert.equal(first.streams[1]!.url, "https://archive.org/download/pioneer-one/season%201/Pioneer%20One%20S01E01.mp4");

    const second = (await (await fetch(`${addon.url}/stream/series/ia:pioneer-one:1:2.json`)).json()) as {
      streams: Array<{ url: string; "x-kinora": { filename: string } }>;
    };
    assert.equal(second.streams[0]!["x-kinora"].filename, "Pioneer One S01E02.mp4");
    assert.equal(second.streams[0]!.url, `${addon.url}/torrent/pioneer-one/2`);

    const missing = (await (await fetch(`${addon.url}/stream/series/ia:pioneer-one:1:9.json`)).json()) as { streams: unknown[] };
    assert.deepEqual(missing.streams, []);
    const unverified = (await (await fetch(`${addon.url}/meta/series/ia:not-a-series.json`)).json()) as { meta?: unknown };
    assert.equal(unverified.meta, undefined);
  });

  it("returns an empty stream list for closed items and ids from other add-ons", async () => {
    const closed = (await (await fetch(`${addon.url}/stream/movie/ia:closed.json`)).json()) as { streams: unknown[] };
    assert.deepEqual(closed.streams, []);
    const foreign = (await (await fetch(`${addon.url}/stream/movie/other:123.json`)).json()) as { streams: unknown[] };
    assert.deepEqual(foreign.streams, []);
  });

  it("serves byte ranges from the torrent stream endpoint", async () => {
    const res = await fetch(`${addon.url}/torrent/sample/0`, { headers: { Range: "bytes=10-19" } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-type"), "video/mp4");
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(res.headers.get("content-range"), `bytes 10-19/${FILE_SIZE}`);
    assert.equal(res.headers.get("content-length"), "10");
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.deepEqual(bytes, FILE_BYTES.subarray(10, 20));
  });

  it("serves open-ended ranges and the whole file", async () => {
    const tail = await fetch(`${addon.url}/torrent/sample/0`, { headers: { Range: `bytes=${FILE_SIZE - 5}-` } });
    assert.equal(tail.status, 206);
    assert.deepEqual(Buffer.from(await tail.arrayBuffer()), FILE_BYTES.subarray(FILE_SIZE - 5));
    const whole = await fetch(`${addon.url}/torrent/sample/0`);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("content-range"), null);
    assert.equal((await whole.arrayBuffer()).byteLength, FILE_SIZE);
  });

  it("answers HEAD without a body and refuses unsatisfiable ranges", async () => {
    const head = await fetch(`${addon.url}/torrent/sample/0`, { method: "HEAD", headers: { Range: "bytes=0-9" } });
    assert.equal(head.status, 206);
    assert.equal(head.headers.get("content-length"), "10");
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    const bad = await fetch(`${addon.url}/torrent/sample/0`, { headers: { Range: "bytes=999999-" } });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get("content-range"), `bytes */${FILE_SIZE}`);
  });

  it("refuses unknown torrent files and paths that are not torrent routes", async () => {
    assert.equal((await fetch(`${addon.url}/torrent/sample/1`)).status, 404);
    assert.equal((await fetch(`${addon.url}/torrent/..%2Fetc/0`)).status, 404);
    assert.equal((await fetch(`${addon.url}/torrent/sample/999`)).status, 404);
    assert.equal((await fetch(`${addon.url}/torrent/sample/0/extra`)).status, 404);
  });

  it("reports health without leaking anything", async () => {
    const res = await fetch(`${addon.url}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; version: string };
    assert.equal(body.ok, true);
    assert.equal(body.version, "0.2.3");
  });
});
