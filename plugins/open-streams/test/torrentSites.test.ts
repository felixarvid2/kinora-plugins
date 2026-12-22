import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildMagnetUri, normalizeInfoHash, parseMagnetUri } from "../src/magnet.js";
import {
  TORRENT_SITES,
  TorrentIndexers,
  buildSiteStreams,
  parseSizeBytes,
} from "../src/torrentSites.js";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function textResponse(body: string, contentType = "text/html; charset=utf-8"): Response {
  return new Response(body, { status: 200, headers: { "content-type": contentType } });
}

const HASH_A = "a".repeat(40);
const HASH_B = "b".repeat(40);
const HASH_C = "c".repeat(40);
const HASH_D = "d".repeat(40);

describe("magnet helpers", () => {
  it("normalises hex and base32 info hashes", () => {
    assert.equal(normalizeInfoHash(HASH_A.toUpperCase()), HASH_A);
    // 20 zero bytes in base32.
    assert.equal(normalizeInfoHash("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"), "0".repeat(40));
    assert.equal(normalizeInfoHash("not-a-hash"), null);
  });

  it("reads and builds magnet URIs", () => {
    const parsed = parseMagnetUri(`magnet:?xt=urn:btih:${HASH_B}&dn=The+Matrix+%281999%29`);
    assert.deepEqual(parsed, { infoHash: HASH_B, name: "The Matrix (1999)" });
    assert.equal(parseMagnetUri("https://example.org"), null);
    const built = buildMagnetUri(HASH_A, "A Film");
    assert.match(built, /^magnet:\?xt=urn:btih:aaaaaaaa/);
    assert.match(built, /dn=A%20Film/);
    assert.equal(parseMagnetUri(built)?.infoHash, HASH_A);
  });

  it("parses human sizes", () => {
    assert.equal(parseSizeBytes("1.5 GB"), Math.round(1.5 * 1024 ** 3));
    assert.equal(parseSizeBytes("867.2 MiB"), Math.round(867.2 * 1024 ** 2));
    assert.equal(parseSizeBytes("nonsense"), undefined);
  });
});

describe("Torrentio site registry", () => {
  it("lists the providers Torrentio 0.0.15 scrapes", () => {
    assert.equal(TORRENT_SITES.length, 28);
    const ids = TORRENT_SITES.map((s) => s.id);
    for (const id of [
      "yts",
      "eztv",
      "rarbg",
      "1337x",
      "ext",
      "thepiratebay",
      "kickasstorrents",
      "torrentgalaxy",
      "uindex",
      "knaben",
      "magnetdl",
      "horriblesubs",
      "nyaasi",
      "animetosho",
      "tokyotosho",
      "anidex",
      "nekobt",
      "rutor",
      "rutracker",
      "comando",
      "bludv",
      "micoleaodublado",
      "torrent9",
      "ilcorsaronero",
      "mejortorrent",
      "wolfmax4k",
      "cinecalidad",
      "besttorrents",
    ]) {
      assert.ok(ids.includes(id), `missing ${id}`);
    }
    assert.deepEqual(TORRENT_SITES.filter((s) => s.anime).map((s) => s.id), [
      "horriblesubs",
      "nyaasi",
      "animetosho",
      "tokyotosho",
      "anidex",
      "nekobt",
    ]);
  });
});

describe("TorrentIndexers", () => {
  it("queries APIs, RSS and HTML, then dedupes and ranks the results", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.startsWith("https://apibay.org/q.php")) {
        return jsonResponse([
          {
            id: "1",
            name: "The Matrix 1999 1080p BluRay x264",
            info_hash: HASH_A,
            seeders: "120",
            size: String(2 * 1024 ** 3),
            category: "207",
          },
          {
            id: "2",
            name: "The Matrix Reloaded 2003 1080p",
            info_hash: HASH_D,
            seeders: "999",
            size: "1000",
            category: "207",
          },
          {
            id: "3",
            name: "Matrix Soundtrack FLAC",
            info_hash: HASH_C,
            seeders: "5000",
            size: "1000",
            category: "101",
          },
        ]);
      }
      if (url.startsWith("https://api.knaben.org/v2/search")) {
        return jsonResponse({
          hits: [
            {
              title: "The Matrix 1999 1080p BluRay x264",
              hash: HASH_A,
              seeders: 50,
              bytes: 123,
              categoryId: [2000000, 2001000],
            },
          ],
        });
      }
      if (url.startsWith("https://nyaa.si/")) {
        return textResponse(
          `<rss><channel><item>
            <title>The Matrix 1999 BDRip</title>
            <guid>https://nyaa.si/view/1</guid>
            <nyaa:seeders>77</nyaa:seeders>
            <nyaa:infoHash>${HASH_B}</nyaa:infoHash>
            <nyaa:categoryId>1_2</nyaa:categoryId>
            <nyaa:size>1.4 GiB</nyaa:size>
          </item></channel></rss>`,
          "application/rss+xml",
        );
      }
      if (url.startsWith("https://yts.mx/")) {
        return jsonResponse({
          data: {
            movies: [
              {
                title_long: "The Matrix (1999)",
                url: "https://yts.mx/movies/the-matrix-1999",
                torrents: [{ hash: HASH_A, quality: "1080p", type: "bluray", size_bytes: 2000, seeds: 200 }],
              },
            ],
          },
        });
      }
      return textResponse("not found", "text/plain").clone();
    }) as typeof fetch;

    const indexers = new TorrentIndexers({
      fetch: fakeFetch,
      sites: ["thepiratebay", "knaben", "nyaasi", "yts"],
      cacheTtlMs: 0,
      timeoutMs: 2000,
      totalTimeoutMs: 3000,
    });
    const hits = await indexers.search({ title: "The Matrix", year: 1999, type: "movie" });
    assert.equal(hits.length, 2);
    assert.equal(hits[0]!.infoHash, HASH_A);
    assert.equal(hits[0]!.siteId, "yts");
    assert.equal(hits[1]!.infoHash, HASH_B);
    assert.equal(hits[1]!.siteId, "nyaasi");
    assert.equal(hits[1]!.size, Math.round(1.4 * 1024 ** 3));
    // Audio category on TPB is skipped, and the unrelated sequel is filtered out.
    assert.ok(!hits.some((h) => h.infoHash === HASH_C));
    assert.equal(new Set(hits.map((h) => h.infoHash)).size, hits.length);
    assert.ok(calls.some((url) => url.includes("apibay.org")));
  });

  it("follows detail pages for magnet links and handles direct magnets", async () => {
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "https://kickasstorrents.to/usearch/Matrix%20S01E01/") {
        return textResponse(`<table><tbody>
          <tr>
            <td><a href="/torrent/matrix-s01e01-abc">Matrix S01E01</a></td>
            <td data-title="Size">700 MB</td><td data-title="Seed">42</td>
          </tr>
        </tbody></table>`);
      }
      if (url === "https://kickasstorrents.to/torrent/matrix-s01e01-abc") {
        return textResponse(`<a href="magnet:?xt=urn:btih:${HASH_A}&dn=Matrix+S01E01">Magnet</a>`);
      }
      if (url.startsWith("https://animetosho.org/search")) {
        return textResponse(`<div class="home_list_entry">
          <div class="size">700.0 MB</div>
          <div class="link"><a href="/view/matrix-s01e01">Matrix S01E01</a></div>
          <div class="links"><a href="magnet:?xt=urn:btih:${HASH_B}&dn=Matrix+S01E01">Magnet</a>
          <span title="Seeders: 9 / Leechers: 1">[9/1]</span></div>
        </div>`);
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    const indexers = new TorrentIndexers({
      fetch: fakeFetch,
      sites: ["kickasstorrents", "animetosho"],
      cacheTtlMs: 0,
    });
    const hits = await indexers.search({ title: "Matrix", type: "series", season: 1, episode: 1 });
    assert.deepEqual(hits.map((h) => h.infoHash).sort(), [HASH_A, HASH_B]);
    const kat = hits.find((h) => h.siteId === "kickasstorrents")!;
    assert.equal(kat.size, Math.round(700 * 1024 ** 2));
    assert.equal(kat.seeders, 42);
    assert.equal(kat.quality, "Video");
    const tosho = hits.find((h) => h.siteId === "animetosho")!;
    assert.equal(tosho.seeders, 9);

    const streams = buildSiteStreams(hits, "http://127.0.0.1:8787", { season: 1, episode: 1 });
    assert.equal(streams.length, 2);
    const firstUrl = new URL(streams[0]!.url);
    assert.equal(firstUrl.pathname, `/torrent/magnet/${hits[0]!.infoHash}`);
    assert.equal(firstUrl.searchParams.get("dn"), hits[0]!.title);
    assert.equal(firstUrl.searchParams.get("s"), "1");
    assert.equal(firstUrl.searchParams.get("e"), "1");
    assert.equal(streams[0]!["x-kinora"].kind, "torrent");
    assert.equal(streams[0]!["x-kinora"].sourceName, hits[0]!.siteName);
    assert.match(streams[0]!.title, /S01E01/);
  });

  it("isolates a failing site and returns nothing when disabled", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const indexers = new TorrentIndexers({ fetch: failing, sites: ["yts"], cacheTtlMs: 0, timeoutMs: 100, totalTimeoutMs: 200 });
    assert.deepEqual(await indexers.search({ title: "Anything" }), []);
    const empty = new TorrentIndexers({ fetch: failing, sites: [], cacheTtlMs: 0 });
    assert.deepEqual(await empty.search({ title: "Anything" }), []);
  });
});
