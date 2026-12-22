// The add-on's HTTP surface: a Stremio-protocol server (catalog, meta and
// stream resources for films and series) plus a ranged BitTorrent stream
// endpoint for the Kinora player (or any other player).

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
} from "./archive.js";
import { curatedMoviesCatalog, curatedSeriesCatalog, type CatalogSort } from "./catalog.js";
import { curatedSeries } from "./curated.js";
import {
  ADDON_ID,
  CATALOG_ID,
  CATALOG_MOVIES_NEWEST,
  CATALOG_MOVIES_POPULAR,
  CATALOG_SERIES_NEWEST,
  CATALOG_SERIES_POPULAR,
  buildStreams,
  catalogResponse,
  manifest,
  metaResponse,
  parseSkip,
  type StreamsResponse,
} from "./protocol.js";
import { buildEpisodes, parseSeriesRequestId, type SeriesEpisode } from "./series.js";
import { TorrentEngine, TorrentError, mimeTypeFor, type OpenedTorrentFile } from "./torrent.js";

export interface TorrentProvider {
  listFiles(identifier: string): Promise<Array<{ index: number; path: string; length: number }>>;
  open(identifier: string, fileIndex: number): Promise<OpenedTorrentFile>;
  activeTorrents: number;
  destroy(): Promise<void>;
}

export interface AddonOptions {
  host?: string;
  port?: number;
  cacheDir?: string;
  archiveBaseUrl?: string;
  /** The URL players should use to reach this add-on. Guessed from host/port when omitted. */
  publicUrl?: string;
  archive?: ArchiveClient;
  engine?: TorrentProvider;
  idleMs?: number;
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
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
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

function encodeRFC5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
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

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? "GET";
    if (method === "OPTIONS") {
      res.writeHead(204, baseHeaders("text/plain; charset=utf-8"));
      res.end();
      return;
    }
    if (method !== "GET" && method !== "HEAD") {
      sendJson(res, 405, { error: "only GET and HEAD are supported" });
      return;
    }
    const head = method === "HEAD";
    const url = new URL(req.url ?? "/", "http://addon.local");
    const path = url.pathname;

    try {
      if (path === "/" || path === "/health") {
        sendJson(res, 200, {
          ok: true,
          name: "Kinora Open Streams",
          id: ADDON_ID,
          version: ADDON_VERSION,
          manifest: `${baseUrl}/manifest.json`,
          activeTorrents: engine.activeTorrents,
        }, head);
        return;
      }
      if (path === "/manifest.json") {
        sendJson(res, 200, { ...manifest(), behaviorHints: { configurable: false } }, head);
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
        const extra = catalogExtra(match[3], url.searchParams);
        const search = (extra.get("search") ?? "").trim().slice(0, 100);
        const skip = parseSkip(extra.get("skip") ?? "0");
        const rows = 24;

        if (type === "movie" && (catalogId === CATALOG_MOVIES_POPULAR || catalogId === CATALOG_ID || catalogId === "open-streams")) {
          const result = await archive.search({ text: search, skip, rows });
          sendJson(res, 200, catalogResponse(result), head);
          return;
        }
        if (type === "movie" && catalogId === CATALOG_MOVIES_NEWEST) {
          sendJson(res, 200, await curatedMoviesCatalog(archive, { sort: "newest", search, skip, rows }), head);
          return;
        }
        if (type === "series" && (catalogId === CATALOG_SERIES_POPULAR || catalogId === CATALOG_SERIES_NEWEST)) {
          const sort: CatalogSort = catalogId === CATALOG_SERIES_NEWEST ? "newest" : "popular";
          sendJson(res, 200, await curatedSeriesCatalog(archive, { sort, search, skip, rows }), head);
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
          sendJson(res, 200, body, head);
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
        sendJson(res, 200, body, head);
        return;
      }

      if (path.startsWith("/torrent/")) {
        const parsed = parseTorrentPath(path);
        if (!parsed) {
          sendJson(res, 404, { error: "not found" }, head);
          return;
        }
        const opened = await engine.open(parsed.identifier, parsed.index);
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
          console.error(`[open-streams] stream ${parsed.identifier}/${parsed.index} failed:`, errorMessage(e));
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
        return;
      }

      sendJson(res, 404, { error: "not found" }, head);
    } catch (e) {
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
