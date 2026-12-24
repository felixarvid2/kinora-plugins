import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";
import type { ArchiveClient, ArchiveMetadata } from "../src/archive.js";
import { TORRENT_SITES, type TorrentSiteSearch } from "../src/torrentSites.js";
import { createAddon, type TorrentProvider } from "../src/server.js";
import type { OpenedTorrentFile } from "../src/torrent.js";

const HASH = "1".repeat(40);
const FILE_SIZE = 100_000;
const FILE_BYTES = Buffer.alloc(FILE_SIZE);
for (let i = 0; i < FILE_SIZE; i++) FILE_BYTES[i] = i % 251;

const MOVIE_META: ArchiveMetadata = {
  metadata: {
    identifier: "sample",
    title: "A Sample Film",
    year: "1999",
    mediatype: "movies",
    licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/",
    collection: ["feature_films"],
  },
  files: [
    { name: "sample.mp4", format: "h.264", size: String(FILE_SIZE), height: "480" },
    { name: "sample_archive.torrent", format: "Archive BitTorrent", size: "3000" },
  ],
};

const SERIES_META: ArchiveMetadata = {
  metadata: {
    identifier: "pioneer-one",
    title: "Pioneer One",
    mediatype: "movies",
    licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/",
    collection: ["classic_tv"],
  },
  files: [
    { name: "Pioneer One S01E01.mp4", format: "h.264", size: String(FILE_SIZE), height: "480" },
    { name: "Pioneer One_archive.torrent", format: "Archive BitTorrent", size: "3000" },
  ],
};

let addon: ReturnType<typeof createAddon>;
let sites: TorrentSiteSearch;
const magnetCalls: Array<{ infoHash: string; options?: unknown }> = [];

const fakeEngine: TorrentProvider = {
  async listFiles(identifier) {
    if (identifier === "sample") return [{ index: 0, path: "sample/sample.mp4", length: FILE_SIZE }];
    if (identifier === "pioneer-one") return [{ index: 0, path: "Pioneer One S01E01.mp4", length: FILE_SIZE }];
    return [];
  },
  async open(_identifier, fileIndex) {
    if (fileIndex !== 0) throw new Error("no file");
    return {
      file: undefined as never,
      size: FILE_SIZE,
      name: "sample.mp4",
      infoHash: HASH,
      createReadStream: (start, end) => Readable.from([FILE_BYTES.subarray(start, end + 1)]),
    };
  },
  async openMagnet(infoHash, options): Promise<OpenedTorrentFile> {
    magnetCalls.push({ infoHash, options });
    return {
      file: undefined as never,
      size: FILE_SIZE,
      name: "Sample.Film.1080p.mp4",
      infoHash,
      createReadStream: (start, end) => Readable.from([FILE_BYTES.subarray(start, end + 1)]),
    };
  },
  activeTorrents: 0,
  async destroy() {},
};

const fakeArchive = {
  async metadata(identifier: string): Promise<ArchiveMetadata> {
    if (identifier === "sample") return MOVIE_META;
    if (identifier === "pioneer-one") return SERIES_META;
    throw new Error("missing");
  },
} as unknown as ArchiveClient;

before(async () => {
  sites = {
    async search(query) {
      if (query.type === "series") {
        return [
          {
            siteId: "eztv",
            siteName: "EZTV",
            title: "Pioneer One S01E01 1080p",
            infoHash: "2".repeat(40),
            size: 5000,
            seeders: 11,
            quality: "1080p",
          },
        ];
      }
      return [
        {
          siteId: "yts",
          siteName: "YTS",
          title: "A Sample Film (1999) 1080p",
          infoHash: HASH,
          size: 7000,
          seeders: 20,
          quality: "1080p",
        },
      ];
    },
    list: () => TORRENT_SITES.slice(0, 3),
  };
  addon = createAddon({
    host: "127.0.0.1",
    port: 0,
    cacheDir: "/tmp/kinora-open-streams-site-test-unused",
    archive: fakeArchive,
    engine: fakeEngine,
    cinemaFetch: async url => {
      const series = String(url).includes("/series/");
      return Response.json({ meta: {
        id: "tt1234567", type: series ? "series" : "movie",
        name: series ? "Pioneer One" : "A Sample Film", releaseInfo: series ? "2010" : "1999",
      } });
    },
    torrentSites: sites,
    sourcesFile: "/tmp/kinora-open-streams-site-test-sources.json",
  });
  await addon.listen();
});

after(async () => {
  await addon.close();
});

describe("torrent indexer integration", () => {
  it("resolves Cinemeta movies and episodes through the configured sites", async () => {
    for (const [path, count] of [
      ["movie/tt1234567", 1], ["series/tt1234567%3A1%3A1", 1],
      ["series/tt1234567", 0], ["movie/tt1234567%3A1%3A1", 0],
    ] as const) {
      const response = await fetch(`${addon.url}/stream/${path}.json`);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).streams.length, count);
    }
  });

  it("lists the enabled sites and reports them in health", async () => {
    const res = await fetch(`${addon.url}/sites`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { sites: Array<{ id: string; name: string }> };
    assert.deepEqual(body.sites.map((s) => s.id), ["yts", "eztv", "rarbg"]);
    const health = (await (await fetch(`${addon.url}/health`)).json()) as { torrentSites: number };
    assert.equal(health.torrentSites, 3);
  });

  it("adds site torrent streams before the direct fallback with a magnet URL", async () => {
    const res = await fetch(`${addon.url}/stream/movie/ia:sample.json`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      streams: Array<{ url: string; name: string; "x-kinora": { kind: string; quality: string; sourceName?: string } }>;
    };
    assert.equal(body.streams.length, 3);
    assert.equal(body.streams[0]!.url, `${addon.url}/torrent/sample/0`);
    assert.equal(body.streams[1]!.url, `${addon.url}/torrent/magnet/${HASH}?dn=A+Sample+Film+%281999%29+1080p`);
    assert.equal(body.streams[1]!["x-kinora"].kind, "torrent");
    assert.equal(body.streams[1]!["x-kinora"].quality, "1080p");
    assert.equal(body.streams[1]!["x-kinora"].sourceName, "YTS");
    assert.equal(body.streams[2]!["x-kinora"].kind, "direct");
  });

  it("searches sites for the chosen episode of a series", async () => {
    const res = await fetch(`${addon.url}/stream/series/ia:pioneer-one:1:1.json`);
    const body = (await res.json()) as { streams: Array<{ url: string; name: string; "x-kinora": { kind: string } }> };
    assert.equal(body.streams.length, 3);
    assert.equal(body.streams[0]!.url, `${addon.url}/torrent/pioneer-one/0`);
    assert.match(body.streams[1]!.url, new RegExp(`/torrent/magnet/${"2".repeat(40)}\\?dn=.*&s=1&e=1$`));
    assert.equal(body.streams[1]!["x-kinora"].kind, "torrent");
    assert.equal(body.streams[2]!["x-kinora"].kind, "direct");
  });

  it("serves ranges from a magnet with the episode hint", async () => {
    const url = `${addon.url}/torrent/magnet/${HASH}?dn=Sample&s=1&e=2`;
    const res = await fetch(url, { headers: { Range: "bytes=10-19" } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), `bytes 10-19/${FILE_SIZE}`);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), FILE_BYTES.subarray(10, 20));
    assert.deepEqual(magnetCalls.at(-1), {
      infoHash: HASH,
      options: { displayName: "Sample", season: 1, episode: 2 },
    });
    assert.equal((await fetch(`${addon.url}/torrent/magnet/not-a-hash`)).status, 404);
  });

  it("can be switched off with the string option", async () => {
    const off = createAddon({
      host: "127.0.0.1",
      port: 0,
      archive: fakeArchive,
      engine: fakeEngine,
      torrentSites: "off",
      sourcesFile: "/tmp/kinora-open-streams-site-test-sources.json",
    });
    await off.listen();
    try {
      assert.deepEqual((await (await fetch(`${off.url}/sites`)).json()) as unknown, { sites: [] });
      const body = (await (await fetch(`${off.url}/stream/movie/ia:sample.json`)).json()) as {
        streams: Array<{ url: string }>;
      };
      assert.ok(body.streams.every((s) => !s.url.includes("/torrent/magnet/")));
    } finally {
      await off.close();
    }
  });
});
