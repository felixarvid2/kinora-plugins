// Stremio add-on protocol shapes, and the mapping from Internet Archive items
// to catalog previews, metadata and playable streams.
//
// `x-kinora` is an optional extension used by Kinora's Streams page. Stremio
// ignores it; standard clients only need `name`, `title`, `url` and
// `behaviorHints`.

import {
  ADDON_VERSION,
  ArchiveClient,
  ArchiveError,
  ArchiveFile,
  ArchiveMetadata,
  ArchiveSearchResult,
  archiveDownloadUrl,
  archivePosterUrl,
  collectionNames,
  extensionOf,
  filenameOf,
  identifierFromItemId,
  isOpenItem,
  isVideoFile,
  isValidArchiveId,
  itemIdForIdentifier,
  parseYear,
} from "./archive.js";
import { curatedSeries } from "./curated.js";
import type { CustomSource } from "./customSources.js";
import { type SeriesEpisode } from "./series.js";

export const ADDON_ID = "org.kinora.open-streams";
export const CATALOG_ID = "movies-popular";
export const CATALOG_MOVIES_POPULAR = "movies-popular";
export const CATALOG_MOVIES_NEWEST = "movies-newest";
export const CATALOG_SERIES_POPULAR = "series-popular";
export const CATALOG_SERIES_NEWEST = "series-newest";

export type CatalogId = "cinema-movies" | "cinema-series" | typeof CATALOG_MOVIES_POPULAR | typeof CATALOG_MOVIES_NEWEST | typeof CATALOG_SERIES_POPULAR | typeof CATALOG_SERIES_NEWEST;

export interface CatalogExtra {
  name: string;
  isRequired?: boolean;
  options?: string[];
}

export interface Manifest {
  id: string;
  version: string;
  name: string;
  description: string;
  resources: Array<string | { name: string; types: string[]; idPrefixes?: string[] }>;
  types: string[];
  catalogs: Array<{ type: string; id: string; name: string; extra?: CatalogExtra[] }>;
  idPrefixes: string[];
}

export interface MetaPreview {
  id: string;
  type: "movie" | "series";
  name: string;
  poster: string;
  background?: string;
  description?: string;
  releaseInfo?: string;
  posterShape: "poster";
  behaviorHints?: { defaultVideoId: string };
}

export interface SeriesVideo {
  id: string;
  title: string;
  season: number;
  episode: number;
  overview?: string;
}

export interface MetaDetail {
  id: string;
  type: "movie" | "series";
  name: string;
  poster: string;
  background: string;
  description: string;
  releaseInfo?: string;
  credits?: string;
  externalUrl?: string;
  videos?: SeriesVideo[];
  "x-kinora"?: {
    licenseUrl?: string;
    collections?: string[];
    archiveUrl?: string;
    sourceName?: string;
    pageUrl?: string;
  };
}

export interface StreamObject {
  name: string;
  title: string;
  url: string;
  behaviorHints: {
    filename: string;
    videoSize?: number;
    bingeGroup: string;
  };
  "x-kinora": {
    kind: "torrent" | "direct";
    quality: string;
    filename: string;
    size?: number;
    container: string;
    sourceName?: string;
  };
}

export interface CatalogResponse {
  metas: MetaPreview[];
  cacheMaxAge?: number;
  staleRevalidate?: number;
}

export interface StreamsResponse {
  streams: StreamObject[];
  cacheMaxAge?: number;
}

export interface TorrentFileInfo {
  index: number;
  path: string;
  length: number;
}

export function manifest(customSources: CustomSource[] = [], options: { subtitles?: boolean } = {}): Manifest {
  const prefixes = customSources.length > 0 ? ["ia:", "cs:"] : ["ia:"];
  const subtitlesEnabled = options.subtitles !== false;
  const genres = "Action Adventure Animation Biography Comedy Crime Documentary Drama Family Fantasy History Horror Mystery Romance Sci-Fi Sport Thriller War Western".split(" ");
  const filters = [{ name: "search", isRequired: false }, { name: "genre", options: genres }];
  const catalogs: Manifest["catalogs"] = [
    { type: "movie", id: "cinema-movies", name: "Popular Movies · Cinemeta", extra: [{ name: "search" }, { name: "skip" }] },
    { type: "series", id: "cinema-series", name: "Popular Series · Cinemeta", extra: [{ name: "search" }, { name: "skip" }] },
    { type: "movie", id: CATALOG_MOVIES_POPULAR, name: "Popular Movies", extra: filters },
    { type: "movie", id: CATALOG_MOVIES_NEWEST, name: "Newest Movies", extra: filters },
    { type: "series", id: CATALOG_SERIES_POPULAR, name: "Popular Series", extra: filters },
    { type: "series", id: CATALOG_SERIES_NEWEST, name: "Newest Series", extra: filters },
  ];
  for (const source of customSources) {
    catalogs.push({
      type: "movie",
      id: `custom-${source.id}`,
      name: cleanText(source.name, 64) || source.name,
      extra: [{ name: "search", isRequired: false }],
    });
  }
  return {
    id: ADDON_ID,
    version: ADDON_VERSION,
    name: "Open Streams",
    description:
      "Popular movies and series from Cinemeta. Public-domain and openly licensed films and series from the Internet Archive, plus torrents from the sites Torrentio scrapes, other public indexers and pages the user adds to scrape. Streams are looked up live and played peer-to-peer, with a direct HTTPS source from the Archive as a fallback, and subtitles come from OpenSubtitles through Stremio's subtitle resource.",
    resources: [
      "catalog",
      { name: "meta", types: ["movie", "series"], idPrefixes: [...prefixes, "tt"] },
      { name: "stream", types: ["movie", "series"], idPrefixes: [...prefixes, "tt"] },
      ...(subtitlesEnabled ? [{ name: "subtitles", types: ["movie", "series"], idPrefixes: prefixes }] : []),
    ],
    types: ["movie", "series"],
    catalogs,
    idPrefixes: [...prefixes, "tt"],
  };
}

export function cleanText(value: unknown, maxLength: number): string {
  const raw = Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "";
  return raw
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function titleOf(identifier: string, title: unknown): string {
  return cleanText(title, 160) || cleanText(identifier.replace(/[_-]+/g, " "), 160) || "Untitled";
}

function previewFromDoc(doc: ArchiveSearchResult["docs"][number]): MetaPreview | null {
  if (!isValidArchiveId(doc.identifier)) return null;
  const id = itemIdForIdentifier(doc.identifier);
  const year = parseYear(doc.year);
  const poster = archivePosterUrl(doc.identifier);
  return {
    id,
    type: "movie",
    name: titleOf(doc.identifier, doc.title),
    poster,
    background: poster,
    description: cleanText(doc.description, 360) || undefined,
    releaseInfo: year ? String(year) : undefined,
    posterShape: "poster",
    behaviorHints: { defaultVideoId: id },
  };
}

export function catalogResponse(result: ArchiveSearchResult): CatalogResponse {
  const seen = new Set<string>();
  const metas: MetaPreview[] = [];
  for (const doc of result.docs) {
    const meta = previewFromDoc(doc);
    if (!meta || seen.has(meta.id)) continue;
    seen.add(meta.id);
    metas.push(meta);
  }
  return { metas, cacheMaxAge: 600, staleRevalidate: 3600 };
}

export interface PreviewOptions {
  type?: "movie" | "series";
  name?: string;
  year?: number;
}

/** A catalog preview built from an item's full metadata. */
export function previewFromMetadata(identifier: string, meta: ArchiveMetadata, options: PreviewOptions = {}): MetaPreview {
  const d = ArchiveClient.details(meta);
  const type = options.type ?? "movie";
  const id = itemIdForIdentifier(identifier);
  const poster = archivePosterUrl(identifier);
  const year = options.year ?? d.year;
  return {
    id,
    type,
    name: cleanText(options.name, 160) || titleOf(identifier, d.title),
    poster,
    background: poster,
    description: cleanText(d.description, 360) || undefined,
    releaseInfo: year ? String(year) : undefined,
    posterShape: "poster",
    ...(type === "movie" ? { behaviorHints: { defaultVideoId: id } } : {}),
  };
}

export interface MetaOptions {
  type?: "movie" | "series";
  name?: string;
  year?: number;
  episodes?: SeriesEpisode[];
}

export function metaResponse(identifier: string, meta: ArchiveMetadata, options: MetaOptions = {}) {
  const type = options.type ?? "movie";
  if (type === "series" && !curatedSeries(identifier)) {
    throw new ArchiveError("this item is not in the verified series list", "not_found");
  }
  if (!isOpenItem(meta)) throw new ArchiveError("this item is not in an open collection with an open licence", "invalid");
  const d = ArchiveClient.details(meta);
  const id = itemIdForIdentifier(identifier);
  const poster = archivePosterUrl(identifier);
  const year = options.year ?? d.year;
  const archiveUrl = `https://archive.org/details/${encodeURIComponent(identifier)}`;
  const metaOut: MetaDetail = {
    id,
    type,
    name: cleanText(options.name, 160) || titleOf(identifier, d.title),
    poster,
    background: poster,
    description: cleanText(d.description, 1800) || "A public-domain or openly licensed film from the Internet Archive.",
    releaseInfo: year ? String(year) : undefined,
    credits: cleanText(d.creator, 200) || undefined,
    externalUrl: archiveUrl,
    "x-kinora": {
      licenseUrl: cleanText(d.licenseUrl, 300),
      collections: d.collections.slice(0, 8),
      archiveUrl,
    },
  };
  if (options.episodes) {
    metaOut.videos = options.episodes.map((ep) => ({
      id: `${id}:${ep.season}:${ep.episode}`,
      title: ep.title,
      season: ep.season,
      episode: ep.episode,
      overview: `S${String(ep.season).padStart(2, "0")}E${String(ep.episode).padStart(2, "0")} · ${ep.quality}`,
    }));
  }
  return { meta: metaOut, cacheMaxAge: 1800 };
}

export function parseSearch(search: string): string {
  return search.trim().slice(0, 100);
}

export function parseSkip(skip: string): number {
  const n = Number(skip);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 480) : 0;
}

/** "480p", "720p", "1080p", "4K" from the Archive's width/height, if known. */
export function qualityLabel(file: ArchiveFile | undefined, fileName: string): string {
  const height = Number(file?.height ?? 0);
  const width = Number(file?.width ?? 0);
  // Trust the Archive's own height when it has one. Guessing from width
  // mislabels 4:3 films (640x240 is 240p, not 360p).
  let effective = Number.isFinite(height) && height > 0 ? height : Number.isFinite(width) && width > 0 ? (width * 9) / 16 : 0;
  const fromName = fileName.match(/(?:^|[^0-9])(2160|1080|720|576|480|360|240)p(?![0-9])/i);
  if (fromName) effective = Math.max(effective, Number(fromName[1]));
  if (effective >= 1800) return "4K";
  if (effective >= 1000) return "1080p";
  if (effective >= 700) return "720p";
  if (effective >= 540) return "576p";
  if (effective >= 440) return "480p";
  if (effective >= 330) return "360p";
  if (effective >= 220) return "240p";
  return "Video";
}

function formatScore(file: ArchiveFile | undefined): number {
  const format = (file?.format ?? "").toLowerCase();
  if (format.includes("h.264") || format.includes("h264") || format.includes("x264")) return 45;
  if (format.includes("hires") || format.includes("mpeg4")) return 38;
  if (format.includes("webm") || format.includes("vp9")) return 35;
  if (format.includes("matroska")) return 32;
  if (format.includes("mpeg2")) return 12;
  if (format.includes("ogg")) return 10;
  if (format.includes("cinepack")) return 4;
  return 15;
}

function containerScore(name: string): number {
  switch (extensionOf(name)) {
    case "mp4":
    case "m4v":
      return 50;
    case "webm":
    case "mkv":
      return 45;
    case "mov":
      return 30;
    case "ogv":
      return 25;
    case "avi":
      return 18;
    case "ts":
      return 14;
    case "mpg":
    case "mpeg":
      return 12;
    default:
      return 0;
  }
}

const QUALITY_SCORE: Record<string, number> = {
  "4K": 5000,
  "1080p": 4000,
  "720p": 3000,
  "576p": 2500,
  "480p": 2000,
  "360p": 1500,
  "240p": 1000,
  Video: 500,
};

export function fileScore(file: ArchiveFile | undefined, fileName: string, size: number): number {
  return (QUALITY_SCORE[qualityLabel(file, fileName)] ?? 500) + formatScore(file) + containerScore(fileName) + Math.min(size / 1e12, 0.5);
}

export interface TorrentStreamCandidate {
  file: TorrentFileInfo;
  archive?: ArchiveFile;
  quality: string;
}

export function pickTorrentFiles(files: TorrentFileInfo[], archiveFiles: ArchiveFile[]): TorrentStreamCandidate[] {
  const byName = new Map(archiveFiles.map((f) => [filenameOf(f.name), f]));
  return files
    .filter((f) => f.length >= 50_000 && isVideoFile(f.path))
    .map((file) => {
      const base = filenameOf(file.path);
      const archive = byName.get(base);
      return { file, archive, quality: qualityLabel(archive, base) };
    })
    .sort((a, b) => fileScore(b.archive, filenameOf(b.file.path), b.file.length) - fileScore(a.archive, filenameOf(a.file.path), a.file.length))
    .slice(0, 3);
}

export interface DirectCandidate {
  archive: ArchiveFile;
  quality: string;
  size: number;
}

function directCandidate(archive: ArchiveFile): DirectCandidate | null {
  const size = Number(archive.size ?? 0);
  if (!Number.isFinite(size) || size < 50_000) return null;
  return { archive, quality: qualityLabel(archive, archive.name), size };
}

export function pickDirectFiles(archiveFiles: ArchiveFile[]): DirectCandidate[] {
  return archiveFiles
    .map((archive) => directCandidate(archive))
    .filter((x): x is DirectCandidate => !!x && isVideoFile(x.archive.name))
    .sort((a, b) => fileScore(b.archive, b.archive.name, b.size) - fileScore(a.archive, a.archive.name, a.size))
    .slice(0, 2);
}

export function formatSize(bytes: number | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "size unknown";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export interface BuildStreamsInput {
  identifier: string;
  baseUrl: string;
  metadata: ArchiveMetadata;
  torrentFiles: TorrentFileInfo[];
  /** Whether the torrent file list is missing (HTTPS streams only). */
  directOnly?: boolean;
  /** Restrict the list to one video file, as an episode of a series. */
  onlyFile?: TorrentFileInfo;
}

/**
 * Build the stream list: up to three torrent streams first, then up to two
 * direct HTTPS streams. For a series episode, only the files belonging to
 * that episode are returned. The torrent URLs point back at this add-on,
 * whose range server reads pieces from the local WebTorrent swarm.
 */
export function buildStreams(input: BuildStreamsInput): StreamsResponse {
  const { identifier, metadata, torrentFiles, onlyFile } = input;
  if (!isValidArchiveId(identifier)) return { streams: [] };
  if (!isOpenItem(metadata)) return { streams: [] };
  const base = input.baseUrl.replace(/\/+$/, "");
  const streams: StreamObject[] = [];
  const byName = new Map(metadata.files.map((f) => [filenameOf(f.name), f]));

  if (!input.directOnly) {
    let torrentCandidates: TorrentStreamCandidate[];
    if (onlyFile) {
      const baseName = filenameOf(onlyFile.path);
      const archive = byName.get(baseName);
      torrentCandidates = isVideoFile(onlyFile.path)
        ? [{ file: onlyFile, archive, quality: qualityLabel(archive, baseName) }]
        : [];
    } else {
      torrentCandidates = pickTorrentFiles(torrentFiles, metadata.files);
    }
    for (const candidate of torrentCandidates) {
      const filename = filenameOf(candidate.file.path);
      const size = candidate.file.length;
      streams.push({
        name: `Open Streams Torrent\n${candidate.quality}`,
        title: `${filename}\n${formatSize(size)} · ${candidate.quality} · BitTorrent · Internet Archive`,
        url: `${base}/torrent/${encodeURIComponent(identifier)}/${candidate.file.index}`,
        behaviorHints: {
          filename,
          videoSize: size,
          bingeGroup: `open-streams-torrent-${candidate.quality}`,
        },
        "x-kinora": {
          kind: "torrent",
          quality: candidate.quality,
          filename,
          size,
          container: extensionOf(filename),
        },
      });
    }
  }

  let directCandidates: DirectCandidate[];
  if (onlyFile) {
    const wanted = filenameOf(onlyFile.path).toLowerCase();
    const match = metadata.files.filter((f) => filenameOf(f.name).toLowerCase() === wanted && isVideoFile(f.name));
    directCandidates = match.map(directCandidate).filter((x): x is DirectCandidate => !!x);
  } else {
    directCandidates = pickDirectFiles(metadata.files);
  }
  for (const candidate of directCandidates) {
    const filename = filenameOf(candidate.archive.name);
    streams.push({
      name: `Open Streams Direct\n${candidate.quality}`,
      title: `${filename}\n${formatSize(candidate.size)} · ${candidate.quality} · HTTPS · Internet Archive`,
      url: archiveDownloadUrl(identifier, candidate.archive.name),
      behaviorHints: {
        filename,
        videoSize: candidate.size,
        bingeGroup: `open-streams-direct-${candidate.quality}`,
      },
      "x-kinora": {
        kind: "direct",
        quality: candidate.quality,
        filename,
        size: candidate.size,
        container: extensionOf(filename),
      },
    });
  }

  return { streams, cacheMaxAge: 600 };
}

/** Movie request ids look like `ia:identifier`; series ids add `:season:episode`. */
export function identifierForStreamRequest(itemId: string): string {
  const identifier = identifierFromItemId(itemId);
  if (!identifier) throw new ArchiveError("Open Streams only answers ids starting with ia:", "invalid");
  return identifier;
}

/** The collections an item belongs to, for diagnostics/tests. */
export function itemCollections(meta: ArchiveMetadata): string[] {
  return collectionNames(meta.metadata.collection);
}
