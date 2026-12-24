// Kinora stream-provider plugin runtime. The same Open Streams catalogs,
// scrapers, subtitles and custom pages as the add-on, bundled to run inside
// Kinora's page without a separate server.

import { cinemaCatalog, cinemaMeta, cinemaStreamQuery, combinedCatalog } from "../src/cinemeta.js";
import {
  ArchiveClient,
  archiveDownloadUrl,
  filenameOf,
  identifierFromItemId,
  isCuratedSeriesItem,
  isOpenItem,
  isVideoFile,
  parseYear,
  type ArchiveFile,
  type ArchiveMetadata,
} from "../src/archive.js";
import { curatedMoviesCatalog, curatedSeriesCatalog } from "../src/catalog.js";
import { curatedSeries } from "../src/curated.js";
import { CustomSources, parseCustomItemId } from "../src/customSources.js";
import { buildMagnetUri } from "../src/magnet.js";
import {

  CATALOG_MOVIES_NEWEST,
  CATALOG_MOVIES_POPULAR,
  CATALOG_SERIES_NEWEST,
  CATALOG_SERIES_POPULAR,
  cleanText,
  fileScore,
  formatSize,
  manifest,
  metaResponse,
  qualityLabel,
  type CatalogResponse,
  type StreamObject,
  type StreamsResponse,
} from "../src/protocol.js";
import { buildEpisodes, parseSeriesRequestId } from "../src/series.js";
import { OpenSubtitles } from "../src/subtitles.js";
import { TorrentIndexers, type TorrentSearchQuery } from "../src/torrentSites.js";

interface HostFetchResult {
  status: number;
  url: string;
  contentType: string | null;
  body: string;
}

interface PluginHost {
  fetch(url: string, init?: { headers?: Record<string, string> }): Promise<HostFetchResult>;
  storage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function installBrowserGlobals(host: PluginHost): void {
  const g = globalThis as unknown as Record<string, unknown>;
  // customSources.ts only uses Buffer for base64url item ids. Keep a native
  // Buffer when one exists (Node tests); in a WebView there is none.
  if (!g.Buffer) {
    g.Buffer = {
      from(value: unknown, encoding?: string) {
        if (encoding === "base64url") {
          const bytes = decodeBase64Url(String(value));
          return { toString: (_enc?: string) => new TextDecoder().decode(bytes) };
        }
        const bytes = new TextEncoder().encode(String(value));
        return {
          toString: (enc?: string) => (enc === "base64url" ? encodeBase64Url(bytes) : new TextDecoder().decode(bytes)),
        };
      },
    };
  }
  if (!g.process) g.process = { pid: 1, platform: "browser", env: {} };
  g.__kinoraPluginStorage = host.storage;
}

function makeFetch(host: PluginHost): typeof fetch {
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((value, key) => (headers[key] = value));
      } else if (Array.isArray(init.headers)) {
        for (const [key, value] of init.headers) headers[key] = value;
      } else {
        for (const [key, value] of Object.entries(init.headers)) headers[key] = String(value);
      }
    }
    const run = host.fetch(url, { headers });
    const raw = await new Promise<HostFetchResult>((resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(new Error("The request was aborted."));
        return;
      }
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        fn();
      };
      const onAbort = () => finish(() => reject(new Error("The request was aborted.")));
      signal?.addEventListener("abort", onAbort, { once: true });
      run.then(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error instanceof Error ? error : new Error(String(error)))),
      );
    });
    const bytes = new TextEncoder().encode(raw.body);
    return {
      ok: raw.status >= 200 && raw.status < 300,
      status: raw.status,
      url: raw.url || url,
      headers: {
        get(name: string) {
          return name.toLowerCase() === "content-type" ? raw.contentType : null;
        },
      },
      async arrayBuffer() {
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      },
      async text() {
        return raw.body;
      },
      async json() {
        return JSON.parse(raw.body) as unknown;
      },
    } as unknown as Response;
  };
  return fetchImpl as typeof fetch;
}

function archiveTorrentFile(metadata: ArchiveMetadata): ArchiveFile | undefined {
  return (
    metadata.files.find((f) => (f.format ?? "").toLowerCase() === "archive bittorrent") ??
    metadata.files.find((f) => f.name.toLowerCase().endsWith("_archive.torrent"))
  );
}

function archiveVideoFiles(metadata: ArchiveMetadata): ArchiveFile[] {
  return metadata.files
    .filter((f) => isVideoFile(f.name) && (Number(f.size) || 0) >= 50_000)
    .sort((a, b) => fileScore(b, filenameOf(b.name), Number(b.size) || 0) - fileScore(a, filenameOf(a.name), Number(a.size) || 0));
}

function archiveStreams(identifier: string, metadata: ArchiveMetadata, only?: ArchiveFile): StreamObject[] {
  const videos = only ? [only] : archiveVideoFiles(metadata).slice(0, 3);
  const direct = only ? [only] : archiveVideoFiles(metadata).slice(0, 2);
  const torrentFile = archiveTorrentFile(metadata);
  const streams: StreamObject[] = [];
  if (torrentFile) {
    for (const file of videos) {
      const filename = filenameOf(file.name);
      const quality = qualityLabel(file, filename);
      const size = Number(file.size) || 0;
      streams.push({
        name: `Open Streams Torrent\n${quality}`,
        title: `${filename}\n${formatSize(size)} · ${quality} · BitTorrent · Internet Archive`,
        url: archiveDownloadUrl(identifier, torrentFile.name),
        behaviorHints: { filename, ...(size ? { videoSize: size } : {}), bingeGroup: `open-streams-torrent-${quality}` },
        "x-kinora": {
          kind: "torrent",
          quality,
          filename,
          ...(size ? { size } : {}),
          container: filename.split(".").pop()?.toLowerCase() ?? "",
          sourceName: "Internet Archive",
        },
      });
    }
  }
  for (const file of direct) {
    const filename = filenameOf(file.name);
    const quality = qualityLabel(file, filename);
    const size = Number(file.size) || 0;
    streams.push({
      name: `Open Streams Direct\n${quality}`,
      title: `${filename}\n${formatSize(size)} · ${quality} · HTTPS · Internet Archive`,
      url: archiveDownloadUrl(identifier, file.name),
      behaviorHints: { filename, ...(size ? { videoSize: size } : {}), bingeGroup: `open-streams-direct-${quality}` },
      "x-kinora": {
        kind: "direct",
        quality,
        filename,
        ...(size ? { size } : {}),
        container: filename.split(".").pop()?.toLowerCase() ?? "",
        sourceName: "Internet Archive",
      },
    });
  }
  return streams;
}

function siteStreamsToKinora(hits: Awaited<ReturnType<TorrentIndexers["search"]>>, limit = 15): StreamObject[] {
  const streams: StreamObject[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    if (seen.has(hit.infoHash)) continue;
    seen.add(hit.infoHash);
    const filename = hit.title;
    const ext = /\.(mp4|m4v|webm|mkv|mov|avi|ogv|ts)$/i.exec(filename)?.[1]?.toLowerCase() ?? "torrent";
    streams.push({
      name: `${hit.siteName}\n${hit.quality}`,
      title: `${filename}\n${formatSize(hit.size)} · ${hit.quality} · BitTorrent · ${hit.siteName}${hit.seeders !== undefined ? ` · ${hit.seeders} seeds` : ""}`,
      url: buildMagnetUri(hit.infoHash, filename),
      behaviorHints: {
        filename,
        ...(hit.size ? { videoSize: hit.size } : {}),
        bingeGroup: `open-streams-site-${hit.siteId}-${hit.quality}`,
      },
      "x-kinora": {
        kind: "torrent",
        quality: hit.quality,
        filename,
        ...(hit.size ? { size: hit.size } : {}),
        container: ext,
        sourceName: hit.siteName,
      },
    });
    if (streams.length >= limit) break;
  }
  return streams;
}

function episodesFor(identifier: string, metadata: ArchiveMetadata): ReturnType<typeof buildEpisodes> {
  const series = curatedSeries(identifier);
  if (!series) return [];
  const files = metadata.files.map((file, index) => ({
    index,
    path: file.name,
    length: Number(file.size) || 0,
  }));
  return buildEpisodes(files, metadata.files, [series.name]);
}

export function create(host: PluginHost) {
  installBrowserGlobals(host);
  const fetchImpl = makeFetch(host);
  const archive = new ArchiveClient({ fetch: fetchImpl });
  const sources = new CustomSources({ filePath: "kinora-open-streams-sources.json", fetch: fetchImpl });
  const indexers = new TorrentIndexers({ fetch: fetchImpl });
  const subtitles = new OpenSubtitles({ fetch: fetchImpl });

  const findSites = async (query: TorrentSearchQuery): Promise<StreamObject[]> => {
    try {
      return siteStreamsToKinora(await indexers.search(query));
    } catch {
      return [];
    }
  };

  const manifestBody = () => manifest(sources.list(), { subtitles: true });

  const catalog = async (type: "movie" | "series", id: string, search: string, skip: number, genre = ""): Promise<CatalogResponse> => {
    const rows = 24;
    if ((type === "movie" && id === "cinema-movies") || (type === "series" && id === "cinema-series")) {
      return cinemaCatalog(fetchImpl, type, search, skip, rows);
    }
    if ((type === "movie" && id === CATALOG_MOVIES_POPULAR) || (type === "series" && id === CATALOG_SERIES_POPULAR)) {
      return combinedCatalog(fetchImpl, type, search, skip, rows, offset => type === "movie"
        ? catalogForArchive(search, offset, rows)
        : curatedSeriesCatalog(archive, { sort: "popular", search, skip: offset, rows }), genre);
    }
    if (id.startsWith("custom-")) {
      if (type !== "movie") return { metas: [] };
      return sources.catalog(id.slice("custom-".length), { search, skip, rows });
    }
    if (type === "movie" && (id === "open-streams")) {
      return catalogForArchive(search, skip, rows);
    }
    if ((type === "movie" && id === CATALOG_MOVIES_NEWEST) || (type === "series" && id === CATALOG_SERIES_NEWEST)) {
      const archiveCatalog = type === "movie" ? curatedMoviesCatalog : curatedSeriesCatalog;
      return combinedCatalog(fetchImpl, type, search, skip, rows,
        offset => archiveCatalog(archive, { sort: "newest", search, skip: offset, rows }), genre, true);
    }
    throw new Error("unknown catalog");
  };

  const catalogForArchive = async (search: string, skip: number, rows: number): Promise<CatalogResponse> => {
    const result = await archive.search({ text: search, skip, rows });
    return { metas: result.docs.map((doc) => {
      const id = `ia:${String(doc.identifier)}`;
      const poster = `https://archive.org/services/img/${encodeURIComponent(String(doc.identifier))}`;
      const year = parseYear(doc.year);
      return {
        id,
        type: "movie" as const,
        name: cleanText(doc.title, 160) || String(doc.identifier),
        poster,
        background: poster,
        description: cleanText(doc.description, 360) || undefined,
        releaseInfo: year ? String(year) : undefined,
        posterShape: "poster" as const,
        behaviorHints: { defaultVideoId: id },
      };
    }), cacheMaxAge: 600, staleRevalidate: 3600 };
  };

  const meta = async (type: "movie" | "series", id: string) => {
    if (id.startsWith("tt")) return cinemaMeta(fetchImpl, type, id);
    if (id.startsWith("cs:")) return sources.metaForItem(id);
    const identifier = identifierFromItemId(id);
    if (!identifier) throw new Error("unknown item id");
    if (type === "series") {
      const series = curatedSeries(identifier);
      if (!series) throw new Error("unknown series");
      const metadata = await archive.metadata(identifier);
      if (!isCuratedSeriesItem(identifier, metadata)) throw new Error("not an open series");
      const episodes = episodesFor(identifier, metadata);
      if (episodes.length === 0) throw new Error("no episodes");
      return metaResponse(identifier, metadata, { type: "series", name: series.name, year: series.year, episodes });
    }
    const metadata = await archive.metadata(identifier);
    return metaResponse(identifier, metadata);
  };

  const streams = async (type: "movie" | "series", id: string): Promise<StreamsResponse> => {
    if (id.startsWith("tt")) {
      const query = await cinemaStreamQuery(fetchImpl, type, id);
      return { streams: query ? await findSites(query) : [], cacheMaxAge: 300 };
    }
    if (id.startsWith("cs:")) {
      const parsed = parseCustomItemId(id);
      if (!parsed) return { streams: [] };
      const base = await sources.streamsForItem(id);
      let extra: StreamObject[] = [];
      try {
        const details = await sources.metaForItem(id);
        extra = await findSites({ title: details.meta.name, year: parseYear(details.meta.releaseInfo), type: "movie" });
      } catch {
        // Direct page links still work without metadata.
      }
      return { streams: [...base.streams, ...extra], cacheMaxAge: 300 };
    }
    if (type === "series") {
      const parsed = parseSeriesRequestId(id);
      if (!parsed) return { streams: [] };
      const series = curatedSeries(parsed.identifier);
      if (!series) return { streams: [] };
      const metadata = await archive.metadata(parsed.identifier);
      if (!isCuratedSeriesItem(parsed.identifier, metadata)) return { streams: [] };
      const ep = episodesFor(parsed.identifier, metadata).find(
        (e) => e.season === parsed.season && e.episode === parsed.episode,
      );
      if (!ep) return { streams: [] };
      const archiveFile = metadata.files.find((f) => filenameOf(f.name) === ep.filename);
      const own = archiveFile ? archiveStreams(parsed.identifier, metadata, archiveFile) : [];
      const archiveTorrents = own.filter((s) => s["x-kinora"].kind === "torrent");
      const archiveDirect = own.filter((s) => s["x-kinora"].kind !== "torrent");
      const site = await findSites({
        title: series.name,
        year: series.year,
        type: "series",
        season: parsed.season,
        episode: parsed.episode,
      });
      return { streams: [...archiveTorrents, ...site, ...archiveDirect], cacheMaxAge: 300 };
    }
    const identifier = identifierFromItemId(id);
    if (!identifier) return { streams: [] };
    const metadata = await archive.metadata(identifier);
    if (!isOpenItem(metadata)) return { streams: [] };
    const own = archiveStreams(identifier, metadata);
    const details = ArchiveClient.details(metadata);
    const site = await findSites({ title: details.title, year: details.year, type: "movie" });
    const torrents = own.filter((s) => s["x-kinora"].kind === "torrent");
    const direct = own.filter((s) => s["x-kinora"].kind !== "torrent");
    return { streams: [...torrents, ...site, ...direct], cacheMaxAge: 300 };
  };

  return {
    manifest: manifestBody,
    catalog,
    meta,
    streams,
    listSources: () => ({ sources: sources.list() }),
    addSource: (input: unknown) => ({ source: sources.add(input) }),
    updateSource: (id: string, input: unknown) => ({ source: sources.update(id, input) }),
    deleteSource: (id: string) => ({ ok: sources.remove(id) }),
    previewSource: (input: unknown) => sources.preview(input),
    async subtitles(query: { type: "movie" | "series"; title: string; year?: number; season?: number; episode?: number }) {
      return { subtitles: await subtitles.search(query) };
    },
  };
}
