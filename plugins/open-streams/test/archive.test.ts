import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ArchiveClient,
  ArchiveError,
  identifierFromItemId,
  isOpenItem,
  isVideoFile,
  isValidArchiveId,
  itemIdForIdentifier,
  parseYear,
  searchTokens,
  type ArchiveMetadata,
} from "../src/archive.js";
import { buildStreams, qualityLabel, pickDirectFiles, pickTorrentFiles } from "../src/protocol.js";

function openMeta(overrides: Partial<ArchiveMetadata> = {}): ArchiveMetadata {
  return {
    metadata: {
      identifier: "sample",
      title: "A Sample Film",
      mediatype: "movies",
      licenseurl: "http://creativecommons.org/publicdomain/mark/1.0/",
      collection: ["feature_films", "publicdomain"],
      year: "1935",
    },
    files: [
      { name: "sample.mp4", format: "h.264", size: "68512128", height: "480", width: "640" },
      { name: "sample_archive.torrent", format: "Archive BitTorrent", size: "38628" },
    ],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("archive helpers", () => {
  it("accepts only plain Archive identifiers", () => {
    assert.equal(isValidArchiveId("AboutBan1935"), true);
    assert.equal(isValidArchiveId("CC_1916_10_02_ThePawnshop"), true);
    assert.equal(isValidArchiveId("../etc/passwd"), false);
    assert.equal(isValidArchiveId("has space"), false);
    assert.equal(isValidArchiveId(""), false);
    assert.equal(identifierFromItemId("ia:AboutBan1935"), "AboutBan1935");
    assert.equal(identifierFromItemId("tt1234567"), null);
    assert.equal(identifierFromItemId("ia:../x"), null);
    assert.equal(itemIdForIdentifier("x"), "ia:x");
  });

  it("turns a search into Lucene prefix terms and drops punctuation", () => {
    assert.deepEqual(searchTokens("The General! (1926)"), ["The", "General", "1926"]);
    assert.deepEqual(searchTokens("!!!"), []);
    assert.equal(searchTokens("one two three four five six seven eight nine ten").length, 8);
  });

  it("parses years only in a sane range", () => {
    assert.equal(parseYear("1935"), 1935);
    assert.equal(parseYear("released 1922-03-04"), 1922);
    assert.equal(parseYear("n.d."), undefined);
    assert.equal(parseYear("1066"), undefined);
  });

  it("needs an open licence, a film and a curated collection", () => {
    assert.equal(isOpenItem(openMeta()), true);
    assert.equal(isOpenItem(openMeta({ metadata: { ...openMeta().metadata, licenseurl: "" } })), false);
    assert.equal(isOpenItem(openMeta({ metadata: { ...openMeta().metadata, licenseurl: "https://example.com/all-rights-reserved" } })), false);
    assert.equal(isOpenItem(openMeta({ metadata: { ...openMeta().metadata, collection: ["random_uploads"] } })), false);
    assert.equal(isOpenItem(openMeta({ metadata: { ...openMeta().metadata, mediatype: "audio" } })), false);
    assert.equal(isOpenItem(openMeta({ metadata: { ...openMeta().metadata, mediatype: "movies", collection: "prelinger" } })), true);
  });

  it("recognises playable video files and ignores Archive housekeeping files", () => {
    assert.equal(isVideoFile("folder/Film.mp4"), true);
    assert.equal(isVideoFile("Film.MKV"), true);
    assert.equal(isVideoFile("__ia_thumb.jpg"), false);
    assert.equal(isVideoFile(".____padding_file/0"), false);
    assert.equal(isVideoFile("Film.srt"), false);
    assert.equal(isVideoFile("Film_archive.torrent"), false);
  });
});

describe("ArchiveClient", () => {
  it("searches only open film collections with the search term attached", async () => {
    let seen = "";
    const client = new ArchiveClient({
      baseUrl: "https://archive.test",
      fetch: async (input) => {
        seen = String(input);
        return jsonResponse({
          response: {
            numFound: 1,
            docs: [{ identifier: "AboutBan1935", title: "About Bananas", year: "1935" }, { identifier: "../bad" }],
          },
        });
      },
    });
    const result = await client.search({ text: "bananas", skip: 24 });
    const url = new URL(seen);
    const q = url.searchParams.get("q") ?? "";
    assert.match(q, /collection:feature_films/);
    assert.match(q, /licenseurl:\*creativecommons\*/);
    assert.match(q, /title:\(bananas\*\)/);
    assert.equal(url.searchParams.get("page"), "2");
    assert.equal(url.searchParams.get("rows"), "24");
    assert.equal(url.searchParams.get("output"), "json");
    assert.deepEqual(result.docs.map((d) => d.identifier), ["AboutBan1935"]);
  });

  it("returns no docs for a query with nothing searchable", async () => {
    let called = false;
    const client = new ArchiveClient({
      baseUrl: "https://archive.test",
      fetch: async () => {
        called = true;
        return jsonResponse({ response: { numFound: 0, docs: [] } });
      },
    });
    const result = await client.search({ text: "!!!" });
    assert.equal(result.numFound, 0);
    assert.equal(called, false);
  });

  it("loads metadata, refuses non-open items for torrents and caches answers", async () => {
    let metadataCalls = 0;
    let torrentCalls = 0;
    const torrentBytes = new Uint8Array([1, 2, 3, 4]);
    const client = new ArchiveClient({
      baseUrl: "https://archive.test",
      fetch: async (input) => {
        const url = String(input);
        if (url.includes("/metadata/")) {
          metadataCalls++;
          return jsonResponse(openMeta());
        }
        if (url.includes("/download/")) {
          torrentCalls++;
          return new Response(torrentBytes, { status: 200 });
        }
        return jsonResponse({}, 404);
      },
    });
    const meta = await client.metadata("sample");
    assert.equal(meta.files.length, 2);
    const torrent = await client.torrent("sample");
    assert.deepEqual([...torrent.bytes], [1, 2, 3, 4]);
    await client.metadata("sample");
    await client.torrent("sample");
    assert.equal(metadataCalls, 1);
    assert.equal(torrentCalls, 1);
  });

  it("rejects non-open items before fetching a torrent", async () => {
    const client = new ArchiveClient({
      baseUrl: "https://archive.test",
      fetch: async () =>
        jsonResponse(openMeta({ metadata: { ...openMeta().metadata, licenseurl: "https://example.com/closed" } })),
    });
    await assert.rejects(() => client.torrent("sample"), (e: unknown) => e instanceof ArchiveError && e.code === "invalid");
  });

  it("maps upstream errors to ArchiveError", async () => {
    const missing = new ArchiveClient({ baseUrl: "https://archive.test", fetch: async () => new Response("no", { status: 404 }) });
    await assert.rejects(() => missing.metadata("gone"), (e: unknown) => e instanceof ArchiveError && e.code === "not_found");
    const broken = new ArchiveClient({ baseUrl: "https://archive.test", fetch: async () => new Response("not json", { status: 200 }) });
    await assert.rejects(() => broken.metadata("sample"), (e: unknown) => e instanceof ArchiveError && e.code === "upstream");
  });
});

describe("stream building", () => {
  const metadata = openMeta({
    files: [
      { name: "sample.mp4", format: "h.264", size: "68512128", height: "480", width: "640" },
      { name: "sample_512kb.mp4", format: "512Kb MPEG4", size: "45941165", height: "240", width: "320" },
      { name: "sample_edit.mp4", format: "HiRes MPEG4", size: "211573767", height: "240", width: "320" },
      { name: "sample.ogv", format: "Ogg Video", size: "46417991", height: "304", width: "400" },
      { name: "sample_archive.torrent", format: "Archive BitTorrent", size: "38628" },
      { name: "__ia_thumb.jpg", format: "JPEG Thumb", size: "1000" },
    ],
  });
  const torrentFiles = [
    { index: 0, path: "sample/sample.mp4", length: 68512128 },
    { index: 1, path: "sample/sample_512kb.mp4", length: 45941165 },
    { index: 2, path: "sample/sample_edit.mp4", length: 211573767 },
    { index: 3, path: "sample/sample.ogv", length: 46417991 },
    { index: 4, path: "sample/sample_archive.torrent", length: 38628 },
  ];

  it("labels quality from dimensions and file names", () => {
    assert.equal(qualityLabel({ name: "x.mp4", height: "480", width: "640" }, "x.mp4"), "480p");
    assert.equal(qualityLabel({ name: "x.mp4", width: "1920" }, "x.mp4"), "1080p");
    assert.equal(qualityLabel({ name: "x.mp4", width: "640", height: "240" }, "x.mp4"), "240p");
    assert.equal(qualityLabel(undefined, "Film.1080p.mkv"), "1080p");
    assert.equal(qualityLabel(undefined, "Film.mp4"), "Video");
  });

  it("prefers H.264 480p over low-resolution originals and non-video files", () => {
    const picks = pickTorrentFiles(torrentFiles, metadata.files);
    assert.equal(picks.length, 3);
    assert.equal(picks[0]!.file.index, 0);
    assert.equal(picks[0]!.quality, "480p");
    assert.ok(picks.every((p) => [0, 1, 2, 3].includes(p.file.index)));
  });

  it("lists torrents first then direct HTTPS fallbacks with kinora metadata", () => {
    const response = buildStreams({
      identifier: "sample",
      baseUrl: "http://127.0.0.1:8787/",
      metadata,
      torrentFiles,
    });
    assert.equal(response.streams.length, 5);
    assert.ok(response.streams.slice(0, 3).every((s) => s["x-kinora"].kind === "torrent"));
    assert.ok(response.streams.slice(3).every((s) => s["x-kinora"].kind === "direct"));
    assert.equal(response.streams[0]!.url, "http://127.0.0.1:8787/torrent/sample/0");
    assert.equal(response.streams[0]!.behaviorHints.filename, "sample.mp4");
    assert.equal(response.streams[0]!.behaviorHints.videoSize, 68512128);
    assert.match(response.streams[3]!.url, /^https:\/\/archive\.org\/download\/sample\//);
    assert.equal(response.streams[3]!["x-kinora"].filename, "sample.mp4");
  });

  it("returns direct streams only when there is no torrent file list", () => {
    const response = buildStreams({ identifier: "sample", baseUrl: "http://127.0.0.1:8787", metadata, torrentFiles: [], directOnly: true });
    assert.equal(response.streams.length, 2);
    assert.ok(response.streams.every((s) => s["x-kinora"].kind === "direct"));
  });

  it("returns nothing for an item without an open licence", () => {
    const closed = openMeta({ metadata: { ...openMeta().metadata, licenseurl: "" } });
    const response = buildStreams({ identifier: "sample", baseUrl: "http://127.0.0.1:8787", metadata: closed, torrentFiles });
    assert.deepEqual(response.streams, []);
  });

  it("offers the best video files as direct HTTPS fallbacks, including the torrent's own file", () => {
    const direct = pickDirectFiles(metadata.files);
    assert.deepEqual(direct.map((d) => d.archive.name), ["sample.mp4", "sample_edit.mp4"]);
  });
});
