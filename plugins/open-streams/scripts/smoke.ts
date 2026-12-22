// Live end-to-end check against the real Internet Archive and BitTorrent
// swarm. Covers the catalogs (popular and newest films, series), a 4K source,
// a series episode, and byte-range streaming through the add-on.
//
// Run with `npm run smoke`. Needs network access.

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAddon } from "../src/server.js";

interface MetaPreview {
  id: string;
  name: string;
  releaseInfo?: string;
}

interface CatalogBody {
  metas: MetaPreview[];
}

interface StreamsBody {
  streams: Array<{
    name: string;
    title: string;
    url: string;
    "x-kinora": { kind: "torrent" | "direct"; quality: string; filename: string; size?: number };
  }>;
}

interface SeriesMetaBody {
  meta: { name: string; videos: Array<{ id: string; title: string; season: number; episode: number }> };
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  assert.equal(res.status, 200, `${url} answered ${res.status}`);
  return (await res.json()) as T;
}

async function rangeCheck(url: string, label: string): Promise<void> {
  const head = await fetch(url, { headers: { Range: "bytes=0-1023" } });
  assert.equal(head.status, 206, `${label} range request answered ${head.status}`);
  assert.match(head.headers.get("content-range") ?? "", /^bytes 0-1023\/\d+$/);
  const first = new Uint8Array(await head.arrayBuffer());
  assert.equal(first.byteLength, 1024);
  assert.ok(first.some((b) => b !== 0), `${label}: the first kilobyte is all zeroes`);
  console.log(`  ${label}: 206, 1 KiB, content-type ${head.headers.get("content-type")}`);

  const seekStart = 4 * 1024 * 1024;
  const seek = await fetch(url, { headers: { Range: `bytes=${seekStart}-${seekStart + 1023}` } });
  assert.equal(seek.status, 206, `${label} seek range answered ${seek.status}`);
  assert.equal(seek.headers.get("content-range")?.startsWith(`bytes ${seekStart}-${seekStart + 1023}/`), true);
  const mid = new Uint8Array(await seek.arrayBuffer());
  assert.equal(mid.byteLength, 1024);
  assert.ok(mid.some((b) => b !== 0), `${label}: the 4 MiB range is all zeroes`);
  console.log(`  ${label}: 206 at 4 MiB`);
}

const cacheDir = mkdtempSync(join(tmpdir(), "kinora-open-streams-smoke-"));
// The smoke test covers the Internet Archive catalogs and torrent streaming;
// the live torrent indexers are checked separately so a blocked or offline
// indexer site does not make this check slow or flaky.
const addon = createAddon({ host: "127.0.0.1", port: 0, cacheDir, torrentSites: false });
let code = 0;
try {
  await addon.listen();
  console.log(`Add-on listening at ${addon.url}`);

  const manifest = await getJson<{ id: string; name: string; catalogs: Array<{ id: string; type: string }> }>(`${addon.url}/manifest.json`);
  assert.equal(manifest.id, "org.kinora.open-streams");
  assert.deepEqual(
    manifest.catalogs.map((c) => c.id),
    ["movies-popular", "movies-newest", "series-popular", "series-newest"],
  );
  console.log(`Manifest: ${manifest.name} with ${manifest.catalogs.length} catalogs`);

  const popular = await getJson<CatalogBody>(`${addon.url}/catalog/movie/movies-popular.json`);
  assert.ok(popular.metas.length > 0, "popular movies catalog is empty");
  console.log(`Popular movies: ${popular.metas.length}, first is “${popular.metas[0]!.name}”`);

  const search = await getJson<CatalogBody>(`${addon.url}/catalog/movie/movies-popular/search=chaplin.json`);
  assert.ok(search.metas.length > 0, "search returned nothing");
  console.log(`Search “chaplin”: ${search.metas.length}, first is “${search.metas[0]!.name}”`);

  const newest = await getJson<CatalogBody>(`${addon.url}/catalog/movie/movies-newest.json`);
  assert.ok(newest.metas.length >= 10, "newest movies catalog is too small");
  const years = newest.metas.map((m) => Number(m.releaseInfo ?? 0));
  assert.deepEqual(years, [...years].sort((a, b) => b - a), "newest movies are not ordered by year");
  console.log(`Newest movies: ${newest.metas.length}, first is “${newest.metas[0]!.name}” (${newest.metas[0]!.releaseInfo})`);

  // A popular film with a modest-sized first torrent file: fast smoke test.
  let torrentStream: StreamsBody["streams"][number] | undefined;
  let directStream: StreamsBody["streams"][number] | undefined;
  let pickedTitle = "";
  for (const item of popular.metas.slice(0, 8)) {
    const body = await getJson<StreamsBody>(`${addon.url}/stream/movie/${encodeURIComponent(item.id)}.json`);
    const torrent = body.streams.find((s) => s["x-kinora"].kind === "torrent" && (s["x-kinora"].size ?? Infinity) < 400_000_000);
    if (!torrent) continue;
    torrentStream = torrent;
    directStream = body.streams.find((s) => s["x-kinora"].kind === "direct");
    pickedTitle = item.name;
    break;
  }
  assert.ok(torrentStream, "no popular film offered a torrent stream");
  console.log(`Popular stream: “${pickedTitle}” → ${torrentStream["x-kinora"].filename} (${torrentStream["x-kinora"].quality}, ${torrentStream["x-kinora"].kind})`);
  await rangeCheck(torrentStream.url, "Torrent stream");
  if (directStream) {
    const direct = await fetch(directStream.url, { headers: { Range: "bytes=0-1023" } });
    assert.ok(direct.status === 206 || direct.status === 200, `direct HTTPS source answered ${direct.status}`);
    console.log(`  Direct HTTPS fallback: ${direct.status}, ${(await direct.arrayBuffer()).byteLength} bytes`);
  }

  // 4K source: Big Buck Bunny 4K in the Newest Movies catalog.
  const fourKItem = newest.metas.find((m) => m.id === "ia:youtube-aqz-KE-bpKQ");
  assert.ok(fourKItem, "Big Buck Bunny 4K is not in Newest Movies");
  const fourK = await getJson<StreamsBody>(`${addon.url}/stream/movie/${encodeURIComponent(fourKItem.id)}.json`);
  assert.equal(fourK.streams[0]?.["x-kinora"].quality, "4K");
  assert.ok(fourK.streams.some((s) => s["x-kinora"].quality === "480p"), "no lower-quality fallback for the 4K film");
  console.log(`4K film: “${fourKItem.name}” → ${fourK.streams[0]!["x-kinora"].filename} (${fourK.streams[0]!["x-kinora"].quality})`);
  await rangeCheck(fourK.streams[0]!.url, "4K torrent stream");

  // Series: catalogs, episode list and one episode stream.
  const series = await getJson<CatalogBody>(`${addon.url}/catalog/series/series-popular.json`);
  const newestSeries = await getJson<CatalogBody>(`${addon.url}/catalog/series/series-newest.json`);
  assert.ok(series.metas.length >= 3, "series catalog is too small");
  assert.ok(series.metas.some((m) => m.id === "ia:pioneer-one"), "Pioneer One is missing from Popular Series");
  assert.equal(series.metas[0]?.id, "ia:theloneranger_201705");
  assert.equal(newestSeries.metas[0]?.id, "ia:pioneer-one");
  console.log(`Series: ${series.metas.length}; most popular “${series.metas[0]!.name}”, newest “${newestSeries.metas[0]!.name}” (${newestSeries.metas[0]!.releaseInfo})`);

  for (const seriesItem of series.metas.slice(0, 5)) {
    const meta = await getJson<SeriesMetaBody>(`${addon.url}/meta/series/${encodeURIComponent(seriesItem.id)}.json`);
    assert.ok(meta.meta.videos.length >= 2, `${seriesItem.name} has no episodes`);
    console.log(`  ${meta.meta.name}: ${meta.meta.videos.length} episodes, first “${meta.meta.videos[0]!.title}”`);
  }

  const episode = await getJson<StreamsBody>(`${addon.url}/stream/series/ia:pioneer-one:1:1.json`);
  assert.ok(episode.streams.length > 0, "Pioneer One episode 1 has no streams");
  const epTitle = episode.streams[0]!["x-kinora"].filename;
  assert.match(epTitle, /01|S01E01/i, `unexpected episode file ${epTitle}`);
  console.log(`Episode stream: Pioneer One S01E01 → ${epTitle} (${episode.streams[0]!["x-kinora"].quality})`);
  await rangeCheck(episode.streams[0]!.url, "Series episode torrent stream");

  console.log("Smoke test passed.");
} catch (e) {
  code = 1;
  console.error("Smoke test failed:", e);
} finally {
  await addon.close().catch(() => undefined);
  rmSync(cacheDir, { recursive: true, force: true });
}
process.exit(code);
