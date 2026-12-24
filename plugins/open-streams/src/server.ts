// The add-on's HTTP surface: a Stremio-protocol server (catalog, meta and
// stream resources for films and series) plus a ranged BitTorrent stream
// endpoint for the Kinora player (or any other player).

import { cinemaCatalog, cinemaMeta, cinemaStreamQuery, combinedCatalog } from "./cinemeta.js";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ADDON_VERSION,
  ARCHIVE_BASE,
  ArchiveClient,
  ArchiveError,
  identifierFromItemId,
  isCuratedSeriesItem,
  isOpenItem,
  isValidArchiveId,
  parseYear,
  type ArchiveMetadata,
} from "./archive.js";
import { curatedMoviesCatalog, curatedSeriesCatalog } from "./catalog.js";
import { curatedSeries } from "./curated.js";
import {
  CUSTOM_CATALOG_PREFIX,
  CUSTOM_ID_PREFIX,
  CustomSourceError,
  CustomSources,
  defaultSourcesFile,
} from "./customSources.js";
import {
  ADDON_ID,

  CATALOG_MOVIES_NEWEST,
  CATALOG_MOVIES_POPULAR,
  CATALOG_SERIES_NEWEST,
  CATALOG_SERIES_POPULAR,
  buildStreams,
  catalogResponse,
  manifest,
  metaResponse,
  parseSkip,
  type StreamObject,
  type StreamsResponse,
} from "./protocol.js";
import { buildEpisodes, parseSeriesRequestId, type SeriesEpisode } from "./series.js";
import { OpenSubtitles, type SubtitleRequest, type SubtitleSearch } from "./subtitles.js";
import { TorrentEngine, TorrentError, mimeTypeFor, type MagnetFileOptions, type OpenedTorrentFile } from "./torrent.js";
import {
  TorrentIndexers,
  buildSiteStreams,
  type TorrentSearchQuery,
  type TorrentSiteSearch,
} from "./torrentSites.js";

export interface TorrentProvider {
  listFiles(identifier: string): Promise<Array<{ index: number; path: string; length: number }>>;
  open(identifier: string, fileIndex: number): Promise<OpenedTorrentFile>;
  openMagnet?(infoHash: string, options?: MagnetFileOptions): Promise<OpenedTorrentFile>;
  activeTorrents: number;
  destroy(): Promise<void>;
}

export interface AddonOptions {
  cinemaFetch?: typeof fetch;
  host?: string;
  port?: number;
  cacheDir?: string;
  archiveBaseUrl?: string;
  /** The URL players should use to reach this add-on. Guessed from host/port when omitted. */
  publicUrl?: string;
  archive?: ArchiveClient;
  engine?: TorrentProvider;
  idleMs?: number;
  /** Where user-added pages to scrape are stored. Defaults to the user's config folder. */
  sourcesFile?: string;
  /** A ready-made custom-source store, mostly for tests. */
  customSources?: CustomSources;
  /**
   * Which built-in torrent indexers to query: a comma-separated list of
   * Torrentio provider ids, "off" to disable them, a ready-made searcher, or
   * omit for all providers.
   */
  torrentSites?: string | TorrentSiteSearch | false;
  /**
   * Subtitle lookup: "off" to disable, a ready-made subtitle searcher, or
   * omit for the built-in OpenSubtitles/Cinemeta lookup.
   */
  subtitles?: string | SubtitleSearch | false;
}

export interface RangeResult {
  start: number;
  end: number;
  partial: boolean;
}

/** Parse one `Range: bytes=...` header. Returns null when it cannot be satisfied. */
export function parseRange(header: string | undefined, size: number): RangeResult | null {
  if (!header) return { start: 0, end: Math.max(0, size - 1), partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || size <= 0) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;
  let start: number;
  let end: number;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? size - 1 : Number(rawEnd);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) return null;
    end = Math.min(end, size - 1);
  }
  if (start >= size || start > end) return null;
  return { start, end, partial: true };
}

function baseHeaders(contentType: string): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Range, Content-Type, If-Range",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
    "X-Content-Type-Options": "nosniff",
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown, head = false) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    ...baseHeaders("application/json; charset=utf-8"),
    "Content-Length": String(payload.byteLength),
    "Cache-Control": "no-store",
  });
  res.end(head ? undefined : payload);
}

function decodePart(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Read `search=...&skip=...` from the Stremio extra path segment and/or query string. */
export function catalogExtra(rawExtra: string | undefined, query: URLSearchParams): URLSearchParams {
  const extra = new URLSearchParams();
  if (rawExtra) {
    for (const pair of rawExtra.split("&")) {
      const eq = pair.indexOf("=");
      const key = eq >= 0 ? decodePart(pair.slice(0, eq)) : decodePart(pair);
      const value = eq >= 0 ? decodePart(pair.slice(eq + 1)) : "";
      if (key && value !== null && !extra.has(key)) extra.set(key, value);
    }
  }
  for (const [key, value] of query) if (!extra.has(key)) extra.set(key, value);
  return extra;
}

function parseTorrentPath(pathname: string): { identifier: string; index: number } | null {
  const match = /^\/torrent\/([^/]+)\/(\d{1,3})$/.exec(pathname);
  if (!match) return null;
  const identifier = decodePart(match[1]!);
  if (!identifier || !isValidArchiveId(identifier)) return null;
  return { identifier, index: Number(match[2]) };
}

function parseMagnetPath(pathname: string): { infoHash: string; index?: number } | null {
  const match = /^\/torrent\/magnet\/([a-fA-F0-9]{40})(?:\/(\d{1,3}))?$/.exec(pathname);
  if (!match) return null;
  return {
    infoHash: match[1]!.toLowerCase(),
    ...(match[2] !== undefined ? { index: Number(match[2]) } : {}),
  };
}

function parseEpisodeParam(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 999 ? n : undefined;
}

function displayNameParam(value: string | null): string | undefined {
  if (!value) return undefined;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  return cleaned || undefined;
}

const MAX_SITE_STREAMS = 15;

function parseSiteSelection(value: string | undefined): TorrentSiteSearch | null {
  if (value === undefined) return new TorrentIndexers();
  const trimmed = value.trim();
  if (!trimmed) return new TorrentIndexers();
  if (/^(off|none|false|0)$/i.test(trimmed)) return null;
  const ids = trimmed.split(/[,\s]+/).map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) return new TorrentIndexers();
  return new TorrentIndexers({ sites: ids });
}

function resolveTorrentSites(option: string | TorrentSiteSearch | false | undefined): TorrentSiteSearch | null {
  if (option === false) return null;
  if (option === undefined) return parseSiteSelection(undefined);
  if (typeof option === "string") return parseSiteSelection(option);
  return option;
}

function resolveSubtitles(option: string | SubtitleSearch | false | undefined): SubtitleSearch | null {
  if (option === false) return null;
  if (option === undefined) return new OpenSubtitles();
  if (typeof option === "object") return option;
  const trimmed = option.trim();
  if (/^(off|none|false|0)$/i.test(trimmed)) return null;
  return new OpenSubtitles();
}

function imdbFromMetadata(metadata: ArchiveMetadata): string | undefined {
  for (const key of ["imdb_id", "imdbid", "imdb", "imdb-id"]) {
    const value = metadata.metadata[key];
    const raw = Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "";
    const match = /\btt\d{5,10}\b/i.exec(raw);
    if (match) return match[0].toLowerCase();
  }
  return undefined;
}

function encodeRFC5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const MAX_BODY_BYTES = 64 * 1024;

/** Browser origins allowed to manage custom pages: Kinora's webview and this computer. */
function isAllowedSourceOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    if (url.protocol === "tauri:") return true;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "tauri.localhost";
  } catch {
    return false;
  }
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on("data", (chunk: Buffer) => {
      if (failed) return;
      size += chunk.byteLength;
      if (size > MAX_BODY_BYTES) {
        failed = true;
        reject(new CustomSourceError("the request body is too large", "invalid"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("error", (e) => {
      if (failed) return;
      failed = true;
      reject(new CustomSourceError(`could not read the request body: ${errorMessage(e)}`, "invalid"));
    });
    req.on("end", () => {
      if (failed) return;
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) {
        reject(new CustomSourceError("the request body is empty; send JSON", "invalid"));
        return;
      }
      try {
        resolve(JSON.parse(text) as unknown);
      } catch {
        reject(new CustomSourceError("the request body is not valid JSON", "invalid"));
      }
    });
  });
}

interface EpisodeCacheEntry {
  episodes: SeriesEpisode[];
  metadata: Awaited<ReturnType<ArchiveClient["metadata"]>>;
  expires: number;
}

export interface Addon {
  readonly server: Server;
  readonly archive: ArchiveClient;
  readonly engine: TorrentProvider;
  readonly sources: CustomSources;
  readonly torrentSites: TorrentSiteSearch | null;
  readonly subtitles: SubtitleSearch | null;
  readonly port: number;
  readonly url: string;
  listen(): Promise<void>;
  close(): Promise<void>;
}

export function createAddon(options: AddonOptions = {}): Addon {
  const host = options.host ?? "127.0.0.1";
  const cacheDir = options.cacheDir ?? join(tmpdir(), "kinora-open-streams");
  const archive = options.archive ?? new ArchiveClient({ baseUrl: options.archiveBaseUrl ?? ARCHIVE_BASE });
  const ownsEngine = !options.engine;
  const engine = options.engine ?? new TorrentEngine(archive, { cacheDir, idleMs: options.idleMs });
  const sources = options.customSources ?? new CustomSources({ filePath: options.sourcesFile ?? defaultSourcesFile() });
  const torrentSites = resolveTorrentSites(options.torrentSites);
  const subtitles = resolveSubtitles(options.subtitles);
  let baseUrl = options.publicUrl?.replace(/\/+$/, "") ?? "";
  let port = options.port ?? 0;
  const episodeCache = new Map<string, EpisodeCacheEntry>();

  const episodesFor = async (identifier: string): Promise<EpisodeCacheEntry> => {
    const series = curatedSeries(identifier);
    if (!series) throw new ArchiveError("this item is not in the verified series list", "not_found");
    const cached = episodeCache.get(identifier);
    if (cached && cached.expires > Date.now()) return cached;
    const [metadata, files] = await Promise.all([archive.metadata(identifier), engine.listFiles(identifier)]);
    if (!isCuratedSeriesItem(identifier, metadata)) {
      throw new ArchiveError("this series is not in an open collection with an open licence", "invalid");
    }
    const episodes = buildEpisodes(files, metadata.files, [series.name]);
    if (episodes.length === 0) throw new ArchiveError("this series has no readable episodes", "not_found");
    const entry: EpisodeCacheEntry = { episodes, metadata, expires: Date.now() + 10 * 60_000 };
    episodeCache.set(identifier, entry);
    return entry;
  };

  const listTorrentFiles = async (identifier: string): Promise<Array<{ index: number; path: string; length: number }>> => {
    try {
      return await engine.listFiles(identifier);
    } catch (e) {
      // A torrent listing problem should not hide working HTTPS streams.
      if (!(e instanceof ArchiveError && (e.code === "not_found" || e.code === "invalid")) && !(e instanceof TorrentError)) {
        console.error(`[open-streams] could not list torrent files for ${identifier}:`, errorMessage(e));
      }
      return [];
    }
  };

  const indexerStreams = async (
    query: TorrentSearchQuery,
    episode?: { season?: number; episode?: number },
  ): Promise<StreamObject[]> => {
    if (!torrentSites) return [];
    let hits;
    try {
      hits = await torrentSites.search(query);
    } catch (e) {
      console.error("[open-streams] torrent site search failed:", errorMessage(e));
      return [];
    }
    return buildSiteStreams(hits, baseUrl, {
      ...(episode?.season !== undefined ? { season: episode.season } : {}),
      ...(episode?.episode !== undefined ? { episode: episode.episode } : {}),
      limit: MAX_SITE_STREAMS,
    });
  };

  const mergeStreams = (archiveStreams: StreamsResponse, extra: StreamObject[]): StreamsResponse => {
    if (extra.length === 0) return archiveStreams;
    const torrents = archiveStreams.streams.filter((stream) => stream["x-kinora"].kind === "torrent");
    const direct = archiveStreams.streams.filter((stream) => stream["x-kinora"].kind !== "torrent");
    return { ...archiveStreams, streams: [...torrents, ...extra, ...direct] };
  };

  const subtitleRequestFor = async (type: "movie" | "series", itemId: string): Promise<Omit<SubtitleRequest, "videoHash" | "videoSize" | "filename"> | null> => {
    if (type === "series") {
      const parsed = parseSeriesRequestId(itemId);
      if (!parsed) return null;
      const series = curatedSeries(parsed.identifier);
      if (!series) return null;
      let imdbId: string | undefined;
      try {
        imdbId = imdbFromMetadata(await archive.metadata(parsed.identifier));
      } catch {
        // The series name and year still resolve through Cinemeta.
      }
      return {
        type: "series",
        title: series.name,
        year: series.year,
        season: parsed.season,
        episode: parsed.episode,
        ...(imdbId ? { imdbId } : {}),
      };
    }
    if (itemId.startsWith(CUSTOM_ID_PREFIX)) {
      try {
        const { meta } = await sources.metaForItem(itemId);
        const year = parseYear(meta.releaseInfo);
        return { type: "movie", title: meta.name, ...(year ? { year } : {}) };
      } catch {
        return null;
      }
    }
    const identifier = identifierFromItemId(itemId);
    if (!identifier) return null;
    const metadata = await archive.metadata(identifier);
    if (!isOpenItem(metadata)) return null;
    const details = ArchiveClient.details(metadata);
    const imdbId = imdbFromMetadata(metadata);
    return {
      type: "movie",
      title: details.title,
      ...(details.year ? { year: details.year } : {}),
      ...(imdbId ? { imdbId } : {}),
    };
  };

  const serveTorrentFile = async (
    req: IncomingMessage,
    res: ServerResponse,
    head: boolean,
    opened: OpenedTorrentFile,
    label: string,
  ) => {
    const rangeHeader = typeof req.headers.range === "string" ? req.headers.range : undefined;
    const range = parseRange(rangeHeader, opened.size);
    if (!range) {
      res.writeHead(416, {
        ...baseHeaders("application/octet-stream"),
        "Content-Range": `bytes */${opened.size}`,
      });
      res.end();
      return;
    }
    const length = range.end - range.start + 1;
    const headers: Record<string, string> = {
      ...baseHeaders(mimeTypeFor(opened.name)),
      "Accept-Ranges": "bytes",
      "Content-Length": String(length),
      "Cache-Control": "no-store",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeRFC5987(opened.name)}`,
    };
    if (range.partial) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${opened.size}`;
    res.writeHead(range.partial ? 206 : 200, headers);
    if (head) {
      res.end();
      return;
    }
    const stream = opened.createReadStream(range.start, range.end);
    let finished = false;
    const fail = (e: unknown) => {
      if (finished) return;
      finished = true;
      console.error(`[open-streams] stream ${label} failed:`, errorMessage(e));
      if (!res.headersSent) sendJson(res, 502, { error: "the torrent stream failed" });
      else res.destroy(e instanceof Error ? e : new Error(String(e)));
    };
    stream.on("error", fail);
    res.on("close", () => {
      finished = true;
      if ("destroy" in stream && typeof stream.destroy === "function") stream.destroy();
    });
    stream.pipe(res);
    res.on("finish", () => {
      finished = true;
    });
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://addon.local");
    const path = url.pathname;
    const isSourcesApi = path === "/sources" || path.startsWith("/sources/");
    const origin = req.headers.origin;
    if (isSourcesApi && origin && !isAllowedSourceOrigin(origin)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "pages can only be managed from Kinora or this computer" }));
      return;
    }
    if (method === "OPTIONS") {
      res.writeHead(204, baseHeaders("text/plain; charset=utf-8"));
      res.end();
      return;
    }
    if (isSourcesApi) {
      if (!["GET", "HEAD", "POST", "PUT", "DELETE"].includes(method)) {
        sendJson(res, 405, { error: "only GET, HEAD, POST, PUT and DELETE are supported" });
        return;
      }
    } else if (method !== "GET" && method !== "HEAD") {
      sendJson(res, 405, { error: "only GET and HEAD are supported" });
      return;
    }
    const head = method === "HEAD";

    try {
      if (isSourcesApi) {
        if ((method === "GET" || method === "HEAD") && path === "/sources") {
          sendJson(res, 200, { sources: sources.list() }, head);
          return;
        }
        if (method === "POST" && path === "/sources") {
          const body = await readJsonBody(req);
          sendJson(res, 201, { source: sources.add(body) }, head);
          return;
        }
        if (method === "POST" && path === "/sources/preview") {
          const body = await readJsonBody(req);
          sendJson(res, 200, await sources.preview(body), head);
          return;
        }
        const sourceMatch = /^\/sources\/([^/]+)$/.exec(path);
        if (sourceMatch) {
          const id = decodePart(sourceMatch[1]!);
          if (!id) {
            sendJson(res, 404, { error: "not found" }, head);
            return;
          }
          if (method === "GET" || method === "HEAD") {
            const source = sources.get(id);
            if (!source) {
              sendJson(res, 404, { error: `there is no source with id "${id}"` }, head);
              return;
            }
            sendJson(res, 200, { source }, head);
            return;
          }
          if (method === "PUT") {
            const body = await readJsonBody(req);
            sendJson(res, 200, { source: sources.update(id, body) }, head);
            return;
          }
          if (method === "DELETE") {
            if (!sources.remove(id)) {
              sendJson(res, 404, { error: `there is no source with id "${id}"` }, head);
              return;
            }
            sendJson(res, 200, { ok: true }, head);
            return;
          }
        }
        sendJson(res, 404, { error: "not found" }, head);
        return;
      }

      if (path === "/" || path === "/health") {
        sendJson(res, 200, {
          ok: true,
          name: "Kinora Open Streams",
          id: ADDON_ID,
          version: ADDON_VERSION,
          manifest: `${baseUrl}/manifest.json`,
          activeTorrents: engine.activeTorrents,
          customSources: sources.list().length,
          torrentSites: torrentSites?.list().length ?? 0,
          subtitles: subtitles !== null,
        }, head);
        return;
      }
      if (path === "/sites") {
        sendJson(res, 200, { sites: torrentSites?.list() ?? [] }, head);
        return;
      }
      if (path === "/manifest.json") {
        sendJson(res, 200, { ...manifest(sources.list(), { subtitles: subtitles !== null }), behaviorHints: { configurable: false } }, head);
        return;
      }

      if (path.startsWith("/catalog/")) {
        const match = /^\/catalog\/([^/]+)\/([^/]+?)(?:\/(.+))?\.json$/.exec(path);
        if (!match) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const type = decodePart(match[1]!);
        const catalogId = decodePart(match[2]!);
        if (!type || !catalogId) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const extra = catalogExtra(match[3], url.searchParams);
        const search = (extra.get("search") ?? "").trim().slice(0, 100);
        const skip = parseSkip(extra.get("skip") ?? "0");
        const rows = 24;
        const genre = extra.get("genre") ?? "";

        if ((type === "movie" && catalogId === "cinema-movies") || (type === "series" && catalogId === "cinema-series")) {
          sendJson(res, 200, await cinemaCatalog(options.cinemaFetch ?? fetch, type, search, skip, rows), head);
          return;
        }
        if (catalogId.startsWith(CUSTOM_CATALOG_PREFIX)) {
          const sourceId = catalogId.slice(CUSTOM_CATALOG_PREFIX.length);
          const source = sources.get(sourceId);
          if (!source || type !== source.type) {
            sendJson(res, 404, { error: "unknown catalog" }, head);
            return;
          }
          sendJson(res, 200, await sources.catalog(sourceId, { search, skip, rows }), head);
          return;
        }
        if ((type === "movie" && catalogId === CATALOG_MOVIES_POPULAR) || (type === "series" && catalogId === CATALOG_SERIES_POPULAR)) {
          const page = await combinedCatalog(options.cinemaFetch ?? fetch, type, search, skip, rows, async offset => type === "movie"
            ? catalogResponse(await archive.search({ text: search, skip: offset, rows }))
            : curatedSeriesCatalog(archive, { sort: "popular", search, skip: offset, rows }), genre);
          sendJson(res, 200, page, head);
          return;
        }
        if (type === "movie" && catalogId === "open-streams") {
          const result = await archive.search({ text: search, skip, rows });
          sendJson(res, 200, catalogResponse(result), head);
          return;
        }
        if ((type === "movie" && catalogId === CATALOG_MOVIES_NEWEST) || (type === "series" && catalogId === CATALOG_SERIES_NEWEST)) {
          const archiveCatalog = type === "movie" ? curatedMoviesCatalog : curatedSeriesCatalog;
          const page = await combinedCatalog(options.cinemaFetch ?? fetch, type, search, skip, rows,
            offset => archiveCatalog(archive, { sort: "newest", search, skip: offset, rows }), genre, true);
          sendJson(res, 200, page, head);
          return;
        }
        sendJson(res, 404, { error: "unknown catalog" }, head);
        return;
      }

      if (path.startsWith("/meta/")) {
        const match = /^\/meta\/([^/]+)\/(.+)\.json$/.exec(path);
        if (!match) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const type = decodePart(match[1]!);
        const itemId = decodePart(match[2]!);
        if (!itemId || (type !== "movie" && type !== "series")) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        if (/^tt\d{5,10}$/.test(itemId)) {
          sendJson(res, 200, await cinemaMeta(options.cinemaFetch ?? fetch, type, itemId), head);
          return;
        }
        if (itemId.startsWith(CUSTOM_ID_PREFIX)) {
          if (type !== "movie") {
            sendJson(res, 404, { error: "unknown item id" }, head);
            return;
          }
          sendJson(res, 200, await sources.metaForItem(itemId), head);
          return;
        }
        const identifier = identifierFromItemId(itemId);
        if (!identifier) {
          sendJson(res, 404, { error: "unknown item id" }, head);
          return;
        }
        if (type === "series") {
          const series = curatedSeries(identifier);
          if (!series) {
            sendJson(res, 404, { error: "unknown series" }, head);
            return;
          }
          const entry = await episodesFor(identifier);
          sendJson(res, 200, metaResponse(identifier, entry.metadata, { type: "series", name: series.name, year: series.year, episodes: entry.episodes }), head);
          return;
        }
        const metadata = await archive.metadata(identifier);
        sendJson(res, 200, metaResponse(identifier, metadata), head);
        return;
      }

      if (path.startsWith("/subtitles/")) {
        const match = /^\/subtitles\/([^/]+)\/([^/]+?)(?:\/(.+))?\.json$/.exec(path);
        if (!match) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const type = decodePart(match[1]!);
        const itemId = decodePart(match[2]!);
        const empty = { subtitles: [], cacheMaxAge: 600 };
        if (!subtitles || !itemId || (type !== "movie" && type !== "series")) {
          sendJson(res, 200, empty, head);
          return;
        }
        const extra = catalogExtra(match[3], url.searchParams);
        const videoHash = (extra.get("videoHash") ?? "").trim().slice(0, 80) || undefined;
        const videoSizeNumber = Number(extra.get("videoSize") ?? "");
        const videoSize = Number.isFinite(videoSizeNumber) && videoSizeNumber > 0 ? Math.round(videoSizeNumber) : undefined;
        const filename = displayNameParam(extra.get("filename"));
        let base: Omit<SubtitleRequest, "videoHash" | "videoSize" | "filename"> | null = null;
        try {
          base = await subtitleRequestFor(type, itemId);
        } catch (e) {
          if (!(e instanceof ArchiveError) && !(e instanceof CustomSourceError)) {
            console.error("[open-streams] subtitle metadata lookup failed:", errorMessage(e));
          }
        }
        if (!base) {
          sendJson(res, 200, empty, head);
          return;
        }
        try {
          const found = await subtitles.search({
            ...base,
            ...(videoHash ? { videoHash } : {}),
            ...(videoSize ? { videoSize } : {}),
            ...(filename ? { filename } : {}),
          });
          sendJson(res, 200, { subtitles: found, cacheMaxAge: 1800 }, head);
        } catch (e) {
          console.error("[open-streams] subtitle search failed:", errorMessage(e));
          sendJson(res, 200, { subtitles: [], cacheMaxAge: 300 }, head);
        }
        return;
      }

      if (path.startsWith("/stream/")) {
        const match = /^\/stream\/([^/]+)\/(.+)\.json$/.exec(path);
        if (!match) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const type = decodePart(match[1]!);
        const itemId = decodePart(match[2]!);
        const empty: StreamsResponse = { streams: [] };
        if (!itemId || (type !== "movie" && type !== "series")) {
          sendJson(res, 200, empty, head);
          return;
        }

        if (itemId.startsWith("tt")) {
          const query = await cinemaStreamQuery(options.cinemaFetch ?? fetch, type, itemId);
          const streams = query ? await indexerStreams(query, query) : [];
          sendJson(res, 200, { streams, cacheMaxAge: 300 }, head);
          return;
        }

        if (itemId.startsWith(CUSTOM_ID_PREFIX)) {
          if (type !== "movie") {
            sendJson(res, 200, empty, head);
            return;
          }
          try {
            const baseStreams = await sources.streamsForItem(itemId);
            let extra: StreamObject[] = [];
            if (torrentSites) {
              try {
                const { meta } = await sources.metaForItem(itemId);
                extra = await indexerStreams({ title: meta.name, year: parseYear(meta.releaseInfo), type: "movie" });
              } catch {
                // The page streams still work when metadata (and so indexer lookup) is unavailable.
              }
            }
            sendJson(res, 200, mergeStreams(baseStreams, extra), head);
          } catch (e) {
            if (e instanceof CustomSourceError && (e.code === "not_found" || e.code === "invalid")) {
              sendJson(res, 200, empty, head);
              return;
            }
            throw e;
          }
          return;
        }

        if (type === "series") {
          const parsed = parseSeriesRequestId(itemId);
          if (!parsed) {
            sendJson(res, 200, empty, head);
            return;
          }
          let entry: EpisodeCacheEntry;
          try {
            entry = await episodesFor(parsed.identifier);
          } catch (e) {
            if (e instanceof ArchiveError || e instanceof TorrentError) {
              sendJson(res, 200, empty, head);
              return;
            }
            throw e;
          }
          const episode = entry.episodes.find((ep) => ep.season === parsed.season && ep.episode === parsed.episode);
          if (!episode) {
            sendJson(res, 200, empty, head);
            return;
          }
          const body = buildStreams({
            identifier: parsed.identifier,
            baseUrl,
            metadata: entry.metadata,
            torrentFiles: [],
            onlyFile: { index: episode.fileIndex, path: episode.path, length: episode.size },
          });
          const series = curatedSeries(parsed.identifier);
          const details = ArchiveClient.details(entry.metadata);
          const extra = await indexerStreams(
            {
              title: series?.name ?? details.title,
              year: series?.year ?? details.year,
              type: "series",
              season: parsed.season,
              episode: parsed.episode,
            },
            { season: parsed.season, episode: parsed.episode },
          );
          sendJson(res, 200, mergeStreams(body, extra), head);
          return;
        }

        const identifier = identifierFromItemId(itemId);
        if (!identifier) {
          sendJson(res, 200, empty, head);
          return;
        }
        const metadata = await archive.metadata(identifier);
        if (!isOpenItem(metadata)) {
          sendJson(res, 200, empty, head);
          return;
        }
        const torrentFiles = await listTorrentFiles(identifier);
        const body = buildStreams({
          identifier,
          baseUrl,
          metadata,
          torrentFiles,
          directOnly: torrentFiles.length === 0,
        });
        const details = ArchiveClient.details(metadata);
        const extra = await indexerStreams({ title: details.title, year: details.year, type: "movie" });
        sendJson(res, 200, mergeStreams(body, extra), head);
        return;
      }

      if (path.startsWith("/torrent/magnet/")) {
        const parsedMagnet = parseMagnetPath(path);
        if (!parsedMagnet) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        if (!engine.openMagnet) {
          sendJson(res, 501, { error: "this torrent engine does not support magnet links" }, head);
          return;
        }
        const season = parseEpisodeParam(url.searchParams.get("s"));
        const episode = parseEpisodeParam(url.searchParams.get("e"));
        const displayName = displayNameParam(url.searchParams.get("dn"));
        const opened = await engine.openMagnet(parsedMagnet.infoHash, {
          ...(displayName ? { displayName } : {}),
          ...(season !== undefined ? { season } : {}),
          ...(episode !== undefined ? { episode } : {}),
          ...(parsedMagnet.index !== undefined ? { fileIndex: parsedMagnet.index } : {}),
        });
        await serveTorrentFile(req, res, head, opened, `magnet:${parsedMagnet.infoHash}`);
        return;
      }

      if (path.startsWith("/torrent/")) {
        const parsed = parseTorrentPath(path);
        if (!parsed) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const opened = await engine.open(parsed.identifier, parsed.index);
        await serveTorrentFile(req, res, head, opened, `${parsed.identifier}/${parsed.index}`);
        return;
      }

      sendJson(res, 404, { error: "not found" }, head);
    } catch (e) {
      if (e instanceof CustomSourceError) {
        const status =
          e.code === "conflict"
            ? 409
            : e.code === "upstream"
              ? 502
              : e.code === "not_found"
                ? 404
                : path.startsWith("/sources")
                  ? 400
                  : 404;
        sendJson(res, status, { error: e.message }, head);
        return;
      }
      if (e instanceof ArchiveError) {
        sendJson(res, e.code === "upstream" ? 502 : 404, { error: e.message }, head);
        return;
      }
      if (e instanceof TorrentError) {
        sendJson(res, e.code === "not_found" ? 404 : 502, { error: e.message }, head);
        return;
      }
      console.error("[open-streams] request failed:", e);
      if (!res.headersSent) sendJson(res, 500, { error: "internal add-on error" }, head);
      else res.destroy();
    }
  };

  const server = createServer((req, res) => void handle(req, res));

  const addon: Addon = {
    server,
    archive,
    engine,
    sources,
    torrentSites,
    subtitles,
    get port() {
      return port;
    },
    get url() {
      return baseUrl;
    },
    listen: () =>
      new Promise<void>((resolveListen, rejectListen) => {
        const onError = (e: Error) => {
          server.off("listening", onListening);
          rejectListen(e);
        };
        const onListening = () => {
          server.off("error", onError);
          const address = server.address();
          if (address && typeof address === "object") port = address.port;
          const displayHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host.includes(":") ? `[${host}]` : host;
          baseUrl = options.publicUrl?.replace(/\/+$/, "") ?? `http://${displayHost}:${port}`;
          resolveListen();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, host);
      }),
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      if (ownsEngine) await engine.destroy();
    },
  };
  return addon;
}
