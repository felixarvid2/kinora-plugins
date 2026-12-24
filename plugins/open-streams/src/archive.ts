// Internet Archive client for the Open Streams add-on.
//
// Only items that are in one of the Archive's open film collections, are
// movies, have an Archive BitTorrent, and carry a public-domain or Creative
// Commons licence URL are indexed. The Archive's metadata is contributed by
// uploaders, so this is a filter, not a legal guarantee.

import { curatedIdentifierClause, curatedFilm, curatedSeries, isCuratedIdentifier } from "./curated.js";

export const ARCHIVE_BASE = "https://archive.org";
export const ADDON_VERSION = "0.2.0";
export const USER_AGENT = `KinoraOpenStreams/${ADDON_VERSION} (+https://github.com/felixarvid2/Kinora)`;

export const OPEN_COLLECTIONS = ["feature_films", "prelinger", "animationandcartoons"] as const;
export const OPEN_FORMATS = ["mp4", "m4v", "webm", "mkv", "mov", "ogv", "avi", "mpg", "mpeg", "ts"] as const;

// The live catalog searches the Archive's curated open film collections, plus
// the small set of verified open films in `curated.ts` (they live in other
// collections, such as Community Video).
const OPEN_FILM_QUERY =
  "((collection:feature_films OR collection:prelinger OR collection:animationandcartoons) " +
  `OR ${curatedIdentifierClause()}) ` +
  'AND mediatype:movies AND format:"Archive BitTorrent" ' +
  "AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)";

export const BASE_QUERY = OPEN_FILM_QUERY;

const SEARCH_FIELDS = [
  "identifier",
  "title",
  "year",
  "description",
  "creator",
  "downloads",
  "licenseurl",
  "collection",
];

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const MAX_TORRENT_BYTES = 8 * 1024 * 1024;
const SEARCH_TTL_MS = 10 * 60 * 1000;
const METADATA_TTL_MS = 30 * 60 * 1000;

export class ArchiveError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "upstream" | "invalid",
  ) {
    super(message);
    this.name = "ArchiveError";
  }
}

export interface ArchiveFile {
  name: string;
  format?: string;
  size?: string | number;
  height?: string | number;
  width?: string | number;
  source?: string;
  original?: string;
  length?: string | number;
}

export interface ArchiveMetadata {
  metadata: Record<string, unknown>;
  files: ArchiveFile[];
  server?: string;
  dir?: string;
}

export interface ArchiveSearchDoc {
  identifier: string;
  title?: unknown;
  year?: unknown;
  description?: unknown;
  creator?: unknown;
  downloads?: unknown;
  licenseurl?: unknown;
  collection?: unknown;
}

export interface ArchiveSearchResult {
  numFound: number;
  docs: ArchiveSearchDoc[];
}

export interface ArchiveSearchParams {
  text?: string;
  skip?: number;
  rows?: number;
}

export interface ArchiveClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface CacheEntry<T> {
  value: T;
  expires: number;
}

/** Whether an Archive identifier is safe to put in a URL and a file path. */
export function isValidArchiveId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** Strip the `ia:` prefix Stremio uses for this add-on's ids. */
export function identifierFromItemId(itemId: string): string | null {
  if (!itemId.startsWith("ia:")) return null;
  const id = itemId.slice(3);
  return isValidArchiveId(id) ? id : null;
}

export function itemIdForIdentifier(identifier: string): string {
  return `ia:${identifier}`;
}

/** Split a multi-word search into safe Lucene prefix terms. */
export function searchTokens(text: string): string[] {
  const tokens = text.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
  return tokens.map((t) => t.slice(0, 32)).filter(Boolean).slice(0, 8);
}

function searchClause(text: string): string | null {
  const tokens = searchTokens(text);
  if (tokens.length === 0) return null;
  const terms = tokens.map((t) => `${t}*`).join(" AND ");
  return `(title:(${terms}) OR description:(${terms}))`;
}

export function textValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join("; ");
  return "";
}

export function firstValue(value: unknown): string {
  if (Array.isArray(value)) return textValue(value[0]);
  return textValue(value);
}

/**
 * The Archive marks open items with a Creative Commons / public-domain licence
 * URL. For live search results we also require one of the curated collections,
 * so a random upload cannot opt itself in by copying a licence string alone.
 * A small hand-checked allowlist covers open films and series that live in
 * other Archive collections (Community Video, for instance).
 */
export function isOpenItem(meta: ArchiveMetadata): boolean {
  const license = textValue(meta.metadata.licenseurl).toLowerCase();
  const hasOpenLicense = license.includes("creativecommons.org") || license.includes("publicdomain");
  if (!hasOpenLicense) return false;
  const mediaType = textValue(meta.metadata.mediatype).toLowerCase();
  if (mediaType && mediaType !== "movies" && mediaType !== "movie") return false;
  const identifier = firstValue(meta.metadata.identifier);
  if (isCuratedIdentifier(identifier)) return true;
  const collections = collectionNames(meta.metadata.collection);
  return collections.some((c) => (OPEN_COLLECTIONS as readonly string[]).includes(c));
}

/** Series metadata is only accepted for the verified allowlist. */
export function isCuratedSeriesItem(identifier: string, meta: ArchiveMetadata): boolean {
  return !!curatedSeries(identifier) && openLicenseAndFilm(meta);
}

export function isCuratedFilmItem(identifier: string, meta: ArchiveMetadata): boolean {
  return !!curatedFilm(identifier) && openLicenseAndFilm(meta);
}

function openLicenseAndFilm(meta: ArchiveMetadata): boolean {
  const license = textValue(meta.metadata.licenseurl).toLowerCase();
  if (!license.includes("creativecommons.org") && !license.includes("publicdomain")) return false;
  const mediaType = textValue(meta.metadata.mediatype).toLowerCase();
  return !mediaType || mediaType === "movies" || mediaType === "movie";
}

export function collectionNames(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => textValue(v).split(/[;,]/)).map((s) => s.trim()).filter(Boolean);
  return textValue(value).split(/[;,]/).map((s) => s.trim()).filter(Boolean);
}

/** Files in the Archive item that a video player can play. */
export function isVideoFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.includes("__ia_thumb") || lower.includes(".____padding_file") || lower.startsWith(".")) return false;
  return OPEN_FORMATS.some((ext) => lower.endsWith(`.${ext}`));
}

export function extensionOf(name: string): string {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot + 1) : "";
}

export function filenameOf(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

export function encodeArchivePath(name: string): string {
  return name.split("/").map(encodeURIComponent).join("/");
}

export function archiveDownloadUrl(identifier: string, fileName: string, baseUrl = ARCHIVE_BASE): string {
  return `${baseUrl}/download/${encodeURIComponent(identifier)}/${encodeArchivePath(fileName)}`;
}

export function archivePosterUrl(identifier: string, baseUrl = ARCHIVE_BASE): string {
  return `${baseUrl}/services/img/${encodeURIComponent(identifier)}`;
}

/** First line of a metadata field, for logging and diagnostics. */
export function describeMetadata(meta: ArchiveMetadata): string {
  return `${firstValue(meta.metadata.identifier) || "?"} (${meta.files?.length ?? 0} files)`;
}

export class ArchiveClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly searchCache = new Map<string, CacheEntry<ArchiveSearchResult>>();
  private readonly metadataCache = new Map<string, CacheEntry<ArchiveMetadata>>();
  private readonly torrentCache = new Map<string, CacheEntry<Uint8Array>>();

  constructor(options: ArchiveClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? ARCHIVE_BASE).replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private async getBytes(url: string, maxBytes: number, timeoutMs = this.timeoutMs): Promise<Uint8Array> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ArchiveError(`could not reach the Internet Archive: ${errorMessage(e)}`, "upstream");
    }
    if (response.status === 404) throw new ArchiveError("the Internet Archive has no such item", "not_found");
    if (!response.ok) throw new ArchiveError(`the Internet Archive answered ${response.status}`, "upstream");
    const length = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(length) && length > maxBytes) {
      throw new ArchiveError("the Internet Archive answer is too large", "upstream");
    }
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw new ArchiveError("the Internet Archive answer is too large", "upstream");
    return buffer;
  }

  private async getJson<T>(url: string): Promise<T> {
    const bytes = await this.getBytes(url, MAX_JSON_BYTES);
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as T;
    } catch {
      throw new ArchiveError("the Internet Archive sent something that is not JSON", "upstream");
    }
  }

  /** Search the open film collections, 24 items at a time. */
  async search(params: ArchiveSearchParams = {}): Promise<ArchiveSearchResult> {
    const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
    const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
    const text = (params.text ?? "").trim().slice(0, 100);
    let clause: string | null = null;
    if (text) {
      clause = searchClause(text);
      if (!clause) return { numFound: 0, docs: [] };
    }
    const q = clause ? `(${BASE_QUERY}) AND ${clause}` : BASE_QUERY;
    const cacheKey = `${q}|${skip}|${rows}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.value;

    const url = new URL("/advancedsearch.php", this.baseUrl);
    url.searchParams.set("q", q);
    for (const field of SEARCH_FIELDS) url.searchParams.append("fl[]", field);
    url.searchParams.set("rows", String(rows));
    url.searchParams.set("page", String(Math.floor(skip / rows) + 1));
    url.searchParams.set("output", "json");
    url.searchParams.set("sort[]", "downloads desc");
    const raw = await this.getJson<{ response?: { numFound?: unknown; docs?: unknown } }>(url.toString());
    const numFound = Number(raw.response?.numFound ?? 0);
    const docs = Array.isArray(raw.response?.docs) ? (raw.response!.docs as ArchiveSearchDoc[]) : [];
    const value: ArchiveSearchResult = {
      numFound: Number.isFinite(numFound) ? numFound : 0,
      docs: docs.filter((d) => typeof d?.identifier === "string" && isValidArchiveId(d.identifier)),
    };
    remember(this.searchCache, cacheKey, value, SEARCH_TTL_MS, 100);
    return value;
  }

  /** Download counts for a set of identifiers, used to sort the curated catalogs. */
  async stats(identifiers: string[]): Promise<Map<string, number>> {
    const ids = [...new Set(identifiers.filter(isValidArchiveId))].slice(0, 50);
    const out = new Map<string, number>();
    if (ids.length === 0) return out;
    const url = new URL("/advancedsearch.php", this.baseUrl);
    url.searchParams.set("q", `identifier:(${ids.map((id) => `"${id}"`).join(" OR ")})`);
    url.searchParams.append("fl[]", "identifier");
    url.searchParams.append("fl[]", "downloads");
    url.searchParams.set("rows", String(ids.length));
    url.searchParams.set("output", "json");
    const raw = await this.getJson<{ response?: { docs?: Array<{ identifier?: unknown; downloads?: unknown }> } }>(url.toString());
    const docs = Array.isArray(raw.response?.docs) ? raw.response!.docs : [];
    for (const doc of docs) {
      if (typeof doc.identifier !== "string") continue;
      const downloads = Number(doc.downloads ?? 0);
      out.set(doc.identifier, Number.isFinite(downloads) ? downloads : 0);
    }
    return out;
  }

  /** Full metadata and file list for one item. */
  async metadata(identifier: string): Promise<ArchiveMetadata> {
    if (!isValidArchiveId(identifier)) throw new ArchiveError("bad Archive identifier", "invalid");
    const cached = this.metadataCache.get(identifier);
    if (cached && cached.expires > Date.now()) return cached.value;
    const url = `${this.baseUrl}/metadata/${encodeURIComponent(identifier)}`;
    const raw = await this.getJson<Partial<ArchiveMetadata>>(url);
    if (!raw || typeof raw !== "object" || !raw.metadata || typeof raw.metadata !== "object") {
      throw new ArchiveError("the Internet Archive returned no metadata for this item", "not_found");
    }
    const value: ArchiveMetadata = {
      metadata: raw.metadata,
      files: Array.isArray(raw.files) ? raw.files.filter((f): f is ArchiveFile => typeof f?.name === "string") : [],
      server: typeof raw.server === "string" ? raw.server : undefined,
      dir: typeof raw.dir === "string" ? raw.dir : undefined,
    };
    if (value.files.length === 0) throw new ArchiveError("this Archive item has no files", "not_found");
    remember(this.metadataCache, identifier, value, METADATA_TTL_MS, 200);
    return value;
  }

  /** The item's Archive BitTorrent, checked against the open-content filter. */
  async torrent(identifier: string): Promise<{ bytes: Uint8Array; metadata: ArchiveMetadata }> {
    const metadata = await this.metadata(identifier);
    if (!isOpenItem(metadata)) {
      throw new ArchiveError("this item is not in an open collection with an open licence", "invalid");
    }
    const torrentFile =
      metadata.files.find((f) => (f.format ?? "").toLowerCase() === "archive bittorrent") ??
      metadata.files.find((f) => f.name.toLowerCase().endsWith("_archive.torrent"));
    if (!torrentFile) throw new ArchiveError("this item has no Archive BitTorrent", "not_found");
    const cacheKey = identifier;
    const cached = this.torrentCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return { bytes: cached.value, metadata };
    const bytes = await this.getBytes(archiveDownloadUrl(identifier, torrentFile.name, this.baseUrl), MAX_TORRENT_BYTES, 30_000);
    remember(this.torrentCache, cacheKey, bytes, METADATA_TTL_MS, 60);
    return { bytes, metadata };
  }

  /** The Archive item's licence URL, title, year and collections as plain text. */
  static details(meta: ArchiveMetadata) {
    return {
      title: firstValue(meta.metadata.title).trim(),
      year: parseYear(firstValue(meta.metadata.year) || firstValue(meta.metadata.date)),
      description: textValue(meta.metadata.description),
      creator: textValue(meta.metadata.creator),
      licenseUrl: firstValue(meta.metadata.licenseurl),
      collections: collectionNames(meta.metadata.collection),
    };
  }
}

export function parseYear(value: unknown): number | undefined {
  const text = Array.isArray(value) ? value.join(" ") : String(value ?? "");
  const match = text.match(/\b(1[89]\d{2}|20\d{2}|21\d{2})\b/);
  if (!match) return undefined;
  const year = Number(match[1]);
  return year >= 1800 && year <= 2199 ? year : undefined;
}

function remember<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number, maxEntries: number) {
  if (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + ttlMs });
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
