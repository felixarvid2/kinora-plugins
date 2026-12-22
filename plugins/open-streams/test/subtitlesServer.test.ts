import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ArchiveClient, ArchiveMetadata } from "../src/archive.js";
import { createAddon, type TorrentProvider } from "../src/server.js";
import type { SubtitleRequest, SubtitleSearch } from "../src/subtitles.js";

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
    { name: "sample.mp4", format: "h.264", size: "1000", height: "480" },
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
    { name: "Pioneer One S01E01.mp4", format: "h.264", size: "1000", height: "480" },
    { name: "Pioneer One_archive.torrent", format: "Archive BitTorrent", size: "3000" },
  ],
};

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

const fakeArchive = {
  async metadata(identifier: string): Promise<ArchiveMetadata> {
    if (identifier === "sample") return MOVIE_META;
    if (identifier === "pioneer-one") return SERIES_META;
    throw new Error("missing");
  },
} as unknown as ArchiveClient;

let addon: ReturnType<typeof createAddon>;
const requests: SubtitleRequest[] = [];
const fakeSubtitles: SubtitleSearch = {
  async search(request) {
    requests.push(request);
    return [
      {
        id: "os:1",
        url: "https://subs5.strem.io/en/download/test",
        lang: "eng",
        label: "eng · Sample.Release",
      },
    ];
  },
};

before(async () => {
  addon = createAddon({
    host: "127.0.0.1",
    port: 0,
    archive: fakeArchive,
    engine: fakeEngine,
    torrentSites: false,
    subtitles: fakeSubtitles,
    sourcesFile: "/tmp/kinora-open-streams-subtitle-test-sources.json",
  });
  await addon.listen();
});

after(async () => {
  await addon.close();
});

describe("subtitle resource", () => {
  it("advertises the Stremio subtitles resource in the manifest", async () => {
    const manifest = (await (await fetch(`${addon.url}/manifest.json`)).json()) as {
      resources: Array<string | { name: string; types: string[]; idPrefixes?: string[] }>;
    };
    const subtitles = manifest.resources.find((r) => typeof r === "object" && r.name === "subtitles") as
      | { name: string; types: string[]; idPrefixes?: string[] }
      | undefined;
    assert.deepEqual(subtitles, { name: "subtitles", types: ["movie", "series"], idPrefixes: ["ia:"] });
    const health = (await (await fetch(`${addon.url}/health`)).json()) as { subtitles: boolean };
    assert.equal(health.subtitles, true);
  });

  it("resolves movie metadata and forwards Stremio's video extras", async () => {
    const res = await fetch(`${addon.url}/subtitles/movie/ia:sample/videoHash=abc123&videoSize=999&filename=Sample.1080p.mkv.json`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const body = (await res.json()) as { subtitles: Array<{ id: string; url: string; lang: string }>; cacheMaxAge: number };
    assert.equal(body.subtitles.length, 1);
    assert.equal(body.subtitles[0]!.url, "https://subs5.strem.io/en/download/test");
    assert.equal(body.cacheMaxAge, 1800);
    assert.deepEqual(requests.at(-1), {
      type: "movie",
      title: "A Sample Film",
      year: 1999,
      videoHash: "abc123",
      videoSize: 999,
      filename: "Sample.1080p.mkv",
    });
  });

  it("resolves series episodes", async () => {
    const res = await fetch(`${addon.url}/subtitles/series/ia:pioneer-one:1:2.json`);
    const body = (await res.json()) as { subtitles: Array<{ id: string }> };
    assert.equal(body.subtitles.length, 1);
    assert.deepEqual(requests.at(-1), {
      type: "series",
      title: "Pioneer One",
      year: 2010,
      season: 1,
      episode: 2,
    });
  });

  it("returns an empty list for unknown ids, missing series and disabled subtitles", async () => {
    const empty = (await (await fetch(`${addon.url}/subtitles/movie/ia:nope.json`)).json()) as { subtitles: unknown[] };
    assert.deepEqual(empty.subtitles, []);
    const unknown = (await (await fetch(`${addon.url}/subtitles/movie/tt0133093.json`)).json()) as { subtitles: unknown[] };
    assert.deepEqual(unknown.subtitles, []);
    const badSeries = (await (await fetch(`${addon.url}/subtitles/series/ia:pioneer-one.json`)).json()) as { subtitles: unknown[] };
    assert.deepEqual(badSeries.subtitles, []);

    const off = createAddon({
      host: "127.0.0.1",
      port: 0,
      archive: fakeArchive,
      engine: fakeEngine,
      torrentSites: false,
      subtitles: "off",
      sourcesFile: "/tmp/kinora-open-streams-subtitle-test-sources.json",
    });
    await off.listen();
    try {
      const manifest = (await (await fetch(`${off.url}/manifest.json`)).json()) as {
        resources: Array<string | { name: string }>;
      };
      assert.ok(!manifest.resources.some((r) => typeof r === "object" && r.name === "subtitles"));
      const offBody = (await (await fetch(`${off.url}/subtitles/movie/ia:sample.json`)).json()) as { subtitles: unknown[] };
      assert.deepEqual(offBody.subtitles, []);
    } finally {
      await off.close();
    }
  });
});
