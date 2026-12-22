// Built-in torrent site search, covering the same set of providers Torrentio
// scrapes (YTS, EZTV, 1337x, ThePirateBay, the anime trackers, and the
// regional sites) plus a handful of additional public indexers (Bitsearch,
// Torrents-CSV, LimeTorrents, TheRARBG, BTDigg, AniRena and SubsPlease).
//
// The add-on does not keep a central index. When a player asks for the
// streams of a film or episode, the sites are searched live in parallel and
// the best matches are returned as magnet-backed streams. Each site is
// isolated: a timeout, a Cloudflare challenge, or a site that changed its
// markup only loses that site's results, never the whole request.

import { parse, type HTMLElement } from "node-html-parser";
import { parseYear, searchTokens } from "./archive.js";
import { cleanText, formatSize, qualityLabel, type StreamObject } from "./protocol.js";
import { normalizeInfoHash, parseMagnetUri } from "./magnet.js";

const SITE_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 4_500;
const DEFAULT_TOTAL_TIMEOUT_MS = 7_000;
const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const PER_SITE_LIMIT = 8;
const DETAIL_FETCH_LIMIT = 5;
const MAX_RESULTS = 20;
const MAX_CACHED_QUERIES = 60;

export type TorrentSiteLanguage = "en" | "ru" | "pt" | "fr" | "it" | "es" | "pl";

export interface TorrentSiteInfo {
  id: string;
  name: string;
  homepage: string;
  language: TorrentSiteLanguage;
  /** Torrentio marks these providers as anime indexers. */
  anime?: boolean;
}

/** The providers Torrentio 0.0.15 lists, in the same order. */
export const TORRENT_SITES: readonly TorrentSiteInfo[] = [
  { id: "yts", name: "YTS", homepage: "https://yts.mx", language: "en" },
  { id: "eztv", name: "EZTV", homepage: "https://eztvx.to", language: "en" },
  { id: "rarbg", name: "RARBG", homepage: "https://rarbg.to", language: "en" },
  { id: "1337x", name: "1337x", homepage: "https://1337x.to", language: "en" },
  { id: "ext", name: "EXT", homepage: "https://ext.to", language: "en" },
  { id: "thepiratebay", name: "ThePirateBay", homepage: "https://thepiratebay.org", language: "en" },
  { id: "kickasstorrents", name: "KickassTorrents", homepage: "https://kickasstorrents.to", language: "en" },
  { id: "torrentgalaxy", name: "TorrentGalaxy", homepage: "https://torrentgalaxy.to", language: "en" },
  { id: "uindex", name: "UIndex", homepage: "https://uindex.org", language: "en" },
  { id: "knaben", name: "Knaben", homepage: "https://knaben.org", language: "en" },
  { id: "magnetdl", name: "MagnetDL", homepage: "https://magnetdl.homes", language: "en" },
  { id: "horriblesubs", name: "HorribleSubs", homepage: "https://horriblesubs.info", language: "en", anime: true },
  { id: "nyaasi", name: "NyaaSi", homepage: "https://nyaa.si", language: "en", anime: true },
  { id: "animetosho", name: "AnimeTosho", homepage: "https://animetosho.org", language: "en", anime: true },
  { id: "tokyotosho", name: "TokyoTosho", homepage: "https://www.tokyotosho.info", language: "en", anime: true },
  { id: "anidex", name: "AniDex", homepage: "https://anidex.info", language: "en", anime: true },
  { id: "nekobt", name: "nekoBT", homepage: "https://nekobt.to", language: "en", anime: true },
  { id: "rutor", name: "Rutor", homepage: "https://rutor.info", language: "ru" },
  { id: "rutracker", name: "Rutracker", homepage: "https://rutracker.org", language: "ru" },
  { id: "comando", name: "Comando", homepage: "https://comando.la", language: "pt" },
  { id: "bludv", name: "BluDV", homepage: "https://bludv.xyz", language: "pt" },
  { id: "micoleaodublado", name: "MicoLeaoDublado", homepage: "https://micoleaodublado.com", language: "pt" },
  { id: "torrent9", name: "Torrent9", homepage: "https://www.torrent9.gg", language: "fr" },
  { id: "ilcorsaronero", name: "ilCorSaRoNeRo", homepage: "https://www.ilcorsaronero.link", language: "it" },
  { id: "mejortorrent", name: "MejorTorrent", homepage: "https://www.mejortorrent.wtf", language: "es" },
  { id: "wolfmax4k", name: "Wolfmax4k", homepage: "https://www.wolfmax4k.com", language: "es" },
  { id: "cinecalidad", name: "Cinecalidad", homepage: "https://www.cinecalidad.lat", language: "es" },
  { id: "besttorrents", name: "BestTorrents", homepage: "https://www.besttorrents.pl", language: "pl" },
  // Additional public indexers found beyond Torrentio's provider table.
  { id: "bitsearch", name: "Bitsearch", homepage: "https://bitsearch.eu", language: "en" },
  { id: "torrentscsv", name: "Torrents-CSV", homepage: "https://torrents-csv.com", language: "en" },
  { id: "limetorrents", name: "LimeTorrents", homepage: "https://www.limetorrents.fun", language: "en" },
  { id: "therarbg", name: "TheRARBG", homepage: "https://therarbg.to", language: "en" },
  { id: "btdig", name: "BTDigg", homepage: "https://btdig.com", language: "en" },
  { id: "anirena", name: "AniRena", homepage: "https://www.anirena.com", language: "en", anime: true },
  { id: "subsplease", name: "SubsPlease", homepage: "https://subsplease.org", language: "en", anime: true },
];

export interface TorrentSearchQuery {
  title: string;
  year?: number;
  type?: "movie" | "series";
  season?: number;
  episode?: number;
}

export interface TorrentHit {
  siteId: string;
  siteName: string;
  title: string;
  infoHash: string;
  size?: number;
  seeders?: number;
  quality: string;
  pageUrl?: string;
  language?: TorrentSiteLanguage;
  anime?: boolean;
}

export interface TorrentSiteSearch {
  search(query: TorrentSearchQuery): Promise<TorrentHit[]>;
  list(): readonly TorrentSiteInfo[];
}

export interface TorrentIndexersOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  cacheTtlMs?: number;
  /** Provider ids to use. Omit for all Torrentio providers. */
  sites?: readonly string[];
}

interface SearchContext {
  fetchImpl: typeof fetch;
  deadline: number;
  timeoutMs: number;
}

interface CacheEntry<T> {
  value: T;
  expires: number;
}

interface HtmlSpec {
  searchUrls(query: string): string[];
  rowSelector?: string;
  titleSelector?: string;
  linkSelector?: string;
  linkPattern?: RegExp;
  magnetSelector?: string;
  seedersSelector?: string;
  sizeSelector?: string;
  /** Override link detection when a site's result rows have no item page. */
  direct?: boolean;
}

function requestSignal(ctx: SearchContext): AbortSignal {
  const remaining = ctx.deadline - Date.now();
  if (remaining <= 0) throw new Error("the search budget ran out");
  return AbortSignal.timeout(Math.max(1, Math.min(ctx.timeoutMs, remaining)));
}

async function fetchText(
  url: string,
  ctx: SearchContext,
  accept = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
  extraHeaders: Record<string, string> = {},
): Promise<{ text: string; url: string }> {
  const response = await ctx.fetchImpl(url, {
    headers: {
      "User-Agent": SITE_USER_AGENT,
      Accept: accept,
      "Accept-Language": "en-US,en;q=0.8",
      ...extraHeaders,
    },
    redirect: "follow",
    signal: requestSignal(ctx),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const length = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new Error("response too large");
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > MAX_RESPONSE_BYTES) throw new Error("response too large");
  return { text: new TextDecoder("utf-8").decode(buffer), url: response.url || url };
}

async function fetchJson(url: string, ctx: SearchContext): Promise<unknown> {
  const { text } = await fetchText(url, ctx, "application/json,text/plain;q=0.8,*/*;q=0.5");
  return JSON.parse(text) as unknown;
}

/** Read a redirect's Location without following a magnet: URI. */
async function fetchLocation(url: string, ctx: SearchContext, extraHeaders: Record<string, string> = {}): Promise<string | null> {
  const response = await ctx.fetchImpl(url, {
    headers: {
      "User-Agent": SITE_USER_AGENT,
      Accept: "*/*",
      ...extraHeaders,
    },
    redirect: "manual",
    signal: requestSignal(ctx),
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    return location ? decodeEntities(location) : null;
  }
  if (response.ok) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 64 * 1024) return null;
    const text = new TextDecoder("utf-8").decode(buffer);
    return /magnet:\?[^"'<>\\\s]+/i.exec(text)?.[0] ?? null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;|&#0*38;|&#x0*26;/gi, "&")
    .replace(/&quot;|&#0*34;/gi, '"')
    .replace(/&#0*39;|&apos;|&#x0*27;/gi, "'")
    .replace(/&lt;|&#0*60;/gi, "<")
    .replace(/&gt;|&#0*62;/gi, ">")
    .replace(/&nbsp;|&#0*160;/gi, " ");
}

function plain(value: string, maxLength = 200): string {
  return cleanText(decodeEntities(value), maxLength);
}

/** "1.4 GB", "867.2 MiB" and similar sizes to bytes. */
export function parseSizeBytes(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /(\d+(?:[.,]\d+)?)\s*(TiB|TB|GiB|GB|MiB|MB|KiB|KB|B)\b/i.exec(value);
  if (!match) return undefined;
  const amount = Number(match[1]!.replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  const unit = match[2]!.toUpperCase();
  const factors: Record<string, number> = {
    B: 1,
    KB: 1024,
    KIB: 1024,
    MB: 1024 ** 2,
    MIB: 1024 ** 2,
    GB: 1024 ** 3,
    GIB: 1024 ** 3,
    TB: 1024 ** 4,
    TIB: 1024 ** 4,
  };
  return Math.round(amount * (factors[unit] ?? 1));
}

function firstNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /\d[\d,]*/.exec(value);
  if (!match) return undefined;
  const n = Number(match[0].replace(/,/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

function tagText(block: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, "i").exec(block);
  return match ? decodeEntities(match[1]!).replace(/<[^>]+>/g, " ").trim() : "";
}

function rssItems(xml: string): string[] {
  const items: string[] = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) items.push(match[1]!);
  return items;
}

function resolveHttpUrl(href: string | undefined, base: string): string | undefined {
  if (!href) return undefined;
  const cleaned = decodeEntities(href.trim());
  if (!cleaned || cleaned.startsWith("#") || /^(javascript|mailto|data):/i.test(cleaned)) return undefined;
  try {
    const url = new URL(cleaned, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

function magnetFromHtml(html: string): { infoHash: string; name?: string } | null {
  const decoded = html.replace(/&amp;/gi, "&");
  const match = /magnet:\?[^"'<>\\\s]+/i.exec(decoded);
  if (!match) return null;
  return parseMagnetUri(match[0].replace(/[),.;]+$/, ""));
}

function selectorText(scope: HTMLElement, selector: string | undefined): string {
  if (!selector) return "";
  try {
    const el = scope.querySelector(selector);
    return el ? cleanText(decodeEntities(el.text ?? ""), 200) : "";
  } catch {
    return "";
  }
}

function makeHit(site: TorrentSiteInfo, input: {
  title: string;
  infoHash: string;
  size?: number;
  seeders?: number;
  pageUrl?: string;
}): TorrentHit | null {
  const hash = normalizeInfoHash(input.infoHash);
  if (!hash) return null;
  const title = plain(input.title, 180);
  if (!title) return null;
  const quality = qualityLabel(undefined, title);
  return {
    siteId: site.id,
    siteName: site.name,
    title,
    infoHash: hash,
    ...(input.size && input.size > 0 ? { size: Math.round(input.size) } : {}),
    ...(input.seeders !== undefined && Number.isFinite(input.seeders) ? { seeders: input.seeders } : {}),
    quality,
    ...(input.pageUrl ? { pageUrl: input.pageUrl } : {}),
    language: site.language,
    ...(site.anime ? { anime: true } : {}),
  };
}

function queryText(query: TorrentSearchQuery): string {
  const title = cleanText(query.title, 120);
  if (query.type === "series" && query.season && query.episode) {
    return `${title} S${String(query.season).padStart(2, "0")}E${String(query.episode).padStart(2, "0")}`;
  }
  return title;
}

function episodeCode(query: TorrentSearchQuery): string {
  if (!query.season || !query.episode) return "";
  return `S${String(query.season).padStart(2, "0")}E${String(query.episode).padStart(2, "0")}`;
}

function searchYts(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  if (query.type === "series") return Promise.resolve([]);
  return (async () => {
    const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(query.title)}&limit=10`;
    const raw = await fetchJson(url, ctx);
    if (!isRecord(raw) || !isRecord(raw.data) || !Array.isArray(raw.data.movies)) return [];
    const site = TORRENT_SITES.find((s) => s.id === "yts")!;
    const hits: TorrentHit[] = [];
    for (const movie of raw.data.movies) {
      if (!isRecord(movie) || !Array.isArray(movie.torrents)) continue;
      const movieTitle = [movie.title_long, movie.title].find((v) => typeof v === "string" && v) as string | undefined;
      if (!movieTitle) continue;
      for (const torrent of movie.torrents) {
        if (!isRecord(torrent) || typeof torrent.hash !== "string") continue;
        const type = typeof torrent.type === "string" ? torrent.type : "";
        const suffix = type === "web" ? "WEBRip" : type === "bluray" ? "BluRay" : type ? type.toUpperCase() : "";
        const title = `${movieTitle} ${torrent.quality ?? ""} ${suffix}`.replace(/\s+/g, " ").trim();
        const hit = makeHit(site, {
          title,
          infoHash: torrent.hash,
          size: Number(torrent.size_bytes) || undefined,
          seeders: Number(torrent.seeds) || undefined,
          pageUrl: typeof movie.url === "string" ? movie.url : undefined,
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) return hits;
      }
    }
    return hits;
  })();
}

function searchThePirateBay(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url = `https://apibay.org/q.php?q=${encodeURIComponent(queryText(query))}`;
    const raw = await fetchJson(url, ctx);
    if (!Array.isArray(raw)) return [];
    const site = TORRENT_SITES.find((s) => s.id === "thepiratebay")!;
    const hits: TorrentHit[] = [];
    for (const row of raw) {
      if (!isRecord(row)) continue;
      if (typeof row.id === "string" && row.id === "0") continue;
      const category = Number(row.category ?? 0);
      // The Pirate Bay's video categories are 200-299.
      if (Number.isFinite(category) && category > 0 && (category < 200 || category >= 300)) continue;
      const hit = makeHit(site, {
        title: String(row.name ?? ""),
        infoHash: String(row.info_hash ?? ""),
        size: Number(row.size) || undefined,
        seeders: Number(row.seeders) || undefined,
        pageUrl: `https://thepiratebay.org/description.php?id=${encodeURIComponent(String(row.id ?? ""))}`,
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchKnaben(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url =
      `https://api.knaben.org/v2/search?q=${encodeURIComponent(queryText(query))}` +
      `&sf=title&o=seeders&d=desc&s=${PER_SITE_LIMIT + 2}`;
    const raw = await fetchJson(url, ctx);
    const rows = isRecord(raw) && Array.isArray(raw.hits) ? raw.hits : Array.isArray(raw) ? raw : [];
    const site = TORRENT_SITES.find((s) => s.id === "knaben")!;
    const hits: TorrentHit[] = [];
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const categories = Array.isArray(row.categoryId) ? row.categoryId.map(Number) : [];
      if (categories.length > 0 && !categories.some((id) => id >= 2000000 && id < 3000000)) continue;
      const hash = normalizeInfoHash(row.hash) ?? (typeof row.magnetUrl === "string" ? parseMagnetUri(row.magnetUrl)?.infoHash ?? null : null);
      if (!hash) continue;
      const hit = makeHit(site, {
        title: String(row.title ?? ""),
        infoHash: hash,
        size: Number(row.bytes) || undefined,
        seeders: Number(row.seeders ?? row.liveSeeders) || undefined,
        pageUrl: typeof row.details === "string" ? row.details : undefined,
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchNyaaSi(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url = `https://nyaa.si/?page=rss&q=${encodeURIComponent(queryText(query))}&c=0_0&f=0`;
    const { text } = await fetchText(url, ctx, "application/rss+xml,application/xml;q=0.9,*/*;q=0.5");
    const site = TORRENT_SITES.find((s) => s.id === "nyaasi")!;
    const hits: TorrentHit[] = [];
    for (const item of rssItems(text)) {
      const category = tagText(item, "nyaa:categoryId");
      if (category && !/^[14]_/.test(category)) continue;
      const title = tagText(item, "title");
      const hash = normalizeInfoHash(tagText(item, "nyaa:infoHash")) ?? magnetFromHtml(item)?.infoHash ?? null;
      if (!title || !hash) continue;
      const hit = makeHit(site, {
        title,
        infoHash: hash,
        size: parseSizeBytes(tagText(item, "nyaa:size")),
        seeders: firstNumber(tagText(item, "nyaa:seeders")),
        pageUrl: tagText(item, "guid") || undefined,
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchTokyoTosho(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url = `https://www.tokyotosho.info/rss.php?terms=${encodeURIComponent(queryText(query))}`;
    const { text } = await fetchText(url, ctx, "application/rss+xml,application/xml;q=0.9,*/*;q=0.5");
    const site = TORRENT_SITES.find((s) => s.id === "tokyotosho")!;
    const hits: TorrentHit[] = [];
    for (const item of rssItems(text)) {
      const category = tagText(item, "category").toLowerCase();
      if (/^(music|software|literature|manga|game)/.test(category)) continue;
      const title = tagText(item, "title");
      const description = decodeEntities(item);
      const magnet = /magnet:\?[^"'<>\\\s]+/i.exec(description)?.[0] ?? "";
      const parsed = magnet ? parseMagnetUri(magnet.replace(/[),.;]+$/, "")) : null;
      if (!title || !parsed) continue;
      const sizeMatch = /Size:\s*([\d.,]+\s*[KMGT]?i?B)/i.exec(tagText(item, "description") || description);
      const hit = makeHit(site, {
        title,
        infoHash: parsed.infoHash,
        size: parseSizeBytes(sizeMatch?.[1]),
        pageUrl: tagText(item, "guid") || undefined,
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchRutor(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url = `https://rutor.info/search/0/0/000/0/${encodeURIComponent(queryText(query))}`;
    const { text } = await fetchText(url, ctx);
    const site = TORRENT_SITES.find((s) => s.id === "rutor")!;
    const root = parse(text);
    const hits: TorrentHit[] = [];
    let rows: HTMLElement[] = [];
    try {
      rows = root.querySelectorAll("#index tr.gai, #index tr.tum").slice(0, 20);
    } catch {
      rows = [];
    }
    for (const row of rows) {
      const anchors = row.querySelectorAll("a[href]");
      const magnetAnchor = anchors.find((a) => (a.getAttribute("href") ?? "").startsWith("magnet:"));
      const titleAnchor = anchors.find((a) => /\/torrent\/\d+/.test(a.getAttribute("href") ?? "") && cleanText(a.text ?? "", 200));
      const parsed = magnetAnchor ? parseMagnetUri(magnetAnchor.getAttribute("href") ?? "") : null;
      if (!parsed) continue;
      const title = cleanText(titleAnchor?.text ?? parsed.name ?? "", 180);
      if (!title) continue;
      const cells = row.querySelectorAll("td");
      const sizeText = cells.length >= 2 ? cells[cells.length - 2]?.text ?? "" : "";
      const seeders = firstNumber(row.querySelector(".green")?.text);
      const pageUrl = resolveHttpUrl(titleAnchor?.getAttribute("href"), url);
      const hit = makeHit(site, {
        title,
        infoHash: parsed.infoHash,
        size: parseSizeBytes(sizeText),
        seeders,
        ...(pageUrl ? { pageUrl } : {}),
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function titleWithEpisode(query: TorrentSearchQuery): string {
  const title = cleanText(query.title, 120);
  if (query.type === "series" && query.episode !== undefined) return `${title} ${query.episode}`;
  return title;
}

function searchBitsearch(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url = `https://bitsearch.eu/api/v1/search?q=${encodeURIComponent(queryText(query))}&limit=${PER_SITE_LIMIT + 2}`;
    const raw = await fetchJson(url, ctx);
    const rows = isRecord(raw) && Array.isArray(raw.results) ? raw.results : [];
    const site = TORRENT_SITES.find((s) => s.id === "bitsearch")!;
    const hits: TorrentHit[] = [];
    for (const row of rows) {
      if (!isRecord(row) || typeof row.title !== "string" || typeof row.infohash !== "string") continue;
      const hit = makeHit(site, {
        title: row.title,
        infoHash: row.infohash,
        size: Number(row.size) || undefined,
        seeders: Number(row.seeders) || undefined,
        ...(typeof row.id === "string" ? { pageUrl: `https://bitsearch.eu/torrent/${encodeURIComponent(row.id)}` } : {}),
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchTorrentsCsv(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const url = `https://torrents-csv.com/service/search?q=${encodeURIComponent(queryText(query))}&size=${PER_SITE_LIMIT + 2}`;
    const raw = await fetchJson(url, ctx);
    const rows = isRecord(raw) && Array.isArray(raw.torrents) ? raw.torrents : [];
    const site = TORRENT_SITES.find((s) => s.id === "torrentscsv")!;
    const hits: TorrentHit[] = [];
    for (const row of rows) {
      if (!isRecord(row) || typeof row.name !== "string" || typeof row.infohash !== "string") continue;
      const hit = makeHit(site, {
        title: row.name,
        infoHash: row.infohash,
        size: Number(row.size_bytes) || undefined,
        seeders: Number(row.seeders) || undefined,
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchLimeTorrents(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const site = TORRENT_SITES.find((s) => s.id === "limetorrents")!;
    const bases = ["https://www.limetorrents.fun", "https://www.limetorrents.info", "https://limetorrents.lol"];
    for (const base of bases) {
      try {
        const { text, url } = await fetchText(`${base}/search/all/${encodeURIComponent(queryText(query))}/`, ctx);
        const root = parse(text);
        let rows: HTMLElement[] = [];
        try {
          rows = root.querySelectorAll("table.table2 tr").slice(0, 40);
        } catch {
          rows = [];
        }
        const hits: TorrentHit[] = [];
        for (const row of rows) {
          const anchors = row.querySelectorAll("a[href]");
          const hashAnchor = anchors.find((a) => /itorrents\.(?:net|org|com)\/torrent\/[a-fA-F0-9]{40}\.torrent/i.test(a.getAttribute("href") ?? ""));
          if (!hashAnchor) continue;
          const hashMatch = /itorrents\.(?:net|org|com)\/torrent\/([a-fA-F0-9]{40})\.torrent/i.exec(hashAnchor.getAttribute("href") ?? "");
          if (!hashMatch) continue;
          const titleAnchor = anchors.find((a) => /-torrent-\d+\.html/i.test(a.getAttribute("href") ?? "") && cleanText(a.text ?? "", 180));
          const title = cleanText(titleAnchor?.text ?? "", 180);
          if (!title) continue;
          const cells = row.querySelectorAll("td");
          const size = parseSizeBytes(cells[2]?.text);
          const seeders = firstNumber(cells[3]?.text);
          const pageUrl = resolveHttpUrl(titleAnchor?.getAttribute("href"), url);
          const hit = makeHit(site, {
            title,
            infoHash: hashMatch[1]!,
            size,
            seeders,
            ...(pageUrl ? { pageUrl } : {}),
          });
          if (hit) hits.push(hit);
          if (hits.length >= PER_SITE_LIMIT) break;
        }
        if (hits.length > 0) return hits;
      } catch {
        // Try the next LimeTorrents domain.
      }
    }
    return [];
  })();
}

function searchTheRarbg(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const site = TORRENT_SITES.find((s) => s.id === "therarbg")!;
    const headers = { Cookie: "tgok=1" };
    const searchUrl = `https://therarbg.to/get-posts/keywords:${encodeURIComponent(queryText(query))}/`;
    const page = await fetchText(searchUrl, ctx, undefined, headers);
    const root = parse(page.text);
    const candidates: Array<{ url: string; title: string }> = [];
    const seen = new Set<string>();
    for (const anchor of root.querySelectorAll('a[href^="/post-detail/"]')) {
      const href = resolveHttpUrl(anchor.getAttribute("href"), page.url);
      if (!href || seen.has(href)) continue;
      seen.add(href);
      const title = cleanText(anchor.getAttribute("title") ?? anchor.text ?? "", 180);
      if (!title) continue;
      candidates.push({ url: href, title });
      if (candidates.length >= DETAIL_FETCH_LIMIT) break;
    }
    const hits: TorrentHit[] = [];
    await Promise.all(
      candidates.map(async (candidate) => {
        try {
          const detail = await fetchText(candidate.url, ctx, undefined, headers);
          const magnet = magnetFromHtml(detail.text);
          if (!magnet) return;
          const descRaw = /<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i.exec(detail.text)?.[1] ?? "";
          const desc = decodeEntities(descRaw);
          const stats = /torrent,\s*(.+?)\s+with\s+(\d+)\s+seeders?\s+and\s+(\d+)\s+leechers?/i.exec(desc);
          const hit = makeHit(site, {
            title: candidate.title,
            infoHash: magnet.infoHash,
            size: parseSizeBytes(stats?.[1]),
            seeders: stats ? Number(stats[2]) : undefined,
            pageUrl: candidate.url,
          });
          if (hit) hits.push(hit);
        } catch {
          // One missing detail page only drops that result.
        }
      }),
    );
    return hits.slice(0, PER_SITE_LIMIT);
  })();
}

function searchBtdig(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const site = TORRENT_SITES.find((s) => s.id === "btdig")!;
    const url = `https://btdig.com/search?q=${encodeURIComponent(queryText(query))}`;
    const { text, url: pageUrl } = await fetchText(url, ctx);
    const root = parse(text);
    const hits: TorrentHit[] = [];
    let rows: HTMLElement[] = [];
    try {
      rows = root.querySelectorAll(".one_result").slice(0, 20);
    } catch {
      rows = [];
    }
    for (const row of rows) {
      const anchor = row.querySelector(".torrent_name a");
      const href = resolveHttpUrl(anchor?.getAttribute("href"), pageUrl);
      if (!anchor || !href) continue;
      let pathHash: string | null = null;
      try {
        pathHash = normalizeInfoHash(new URL(href).pathname.split("/").filter(Boolean)[0]);
      } catch {
        pathHash = null;
      }
      if (!pathHash) continue;
      const title = cleanText(anchor.text ?? "", 180);
      if (!title) continue;
      const size = parseSizeBytes(row.querySelector(".torrent_size")?.text);
      const hit = makeHit(site, { title, infoHash: pathHash, size, pageUrl: href });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

function searchAniRena(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const site = TORRENT_SITES.find((s) => s.id === "anirena")!;
    const url = `https://www.anirena.com/?q=${encodeURIComponent(titleWithEpisode(query))}`;
    const { text, url: pageUrl } = await fetchText(url, ctx);
    const root = parse(text);
    let rows: HTMLElement[] = [];
    try {
      rows = root.querySelectorAll("table.tl-table tbody tr").slice(0, 60);
    } catch {
      rows = [];
    }
    const candidates: Array<{ uuid: string; title: string; size?: number; seeders?: number; pageUrl: string }> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const link = row.querySelector("a[href^='/torrent/']");
      const href = link?.getAttribute("href") ?? "";
      const uuid = /\/torrent\/([^/?#]+)/.exec(href)?.[1];
      if (!link || !uuid || seen.has(uuid)) continue;
      const category = row.querySelector("td.col-cat")?.getAttribute("title") ?? "";
      if (category && !/anime|video|movie|tv|live/i.test(category)) continue;
      const title = cleanText(link.text ?? "", 180);
      if (!title) continue;
      const itemUrl = resolveHttpUrl(href, pageUrl);
      if (!itemUrl) continue;
      seen.add(uuid);
      candidates.push({
        uuid,
        title,
        size: parseSizeBytes(row.querySelector(".tl-meta-size")?.text),
        seeders: firstNumber(row.querySelector(".tl-se")?.text),
        pageUrl: itemUrl,
      });
      if (candidates.length >= DETAIL_FETCH_LIMIT) break;
    }
    const hits: TorrentHit[] = [];
    await Promise.all(
      candidates.map(async (candidate) => {
        try {
          const location = await fetchLocation(`https://www.anirena.com/torrents/${encodeURIComponent(candidate.uuid)}/magnet`, ctx);
          if (!location) return;
          const magnet = parseMagnetUri(location.startsWith("magnet:") ? location : new URL(location, pageUrl).href);
          if (!magnet) return;
          const hit = makeHit(site, {
            title: candidate.title,
            infoHash: magnet.infoHash,
            size: candidate.size,
            seeders: candidate.seeders,
            pageUrl: candidate.pageUrl,
          });
          if (hit) hits.push(hit);
        } catch {
          // One failed magnet lookup only drops that result.
        }
      }),
    );
    return hits.slice(0, PER_SITE_LIMIT);
  })();
}

function searchSubsPlease(query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  return (async () => {
    const site = TORRENT_SITES.find((s) => s.id === "subsplease")!;
    const url = `https://subsplease.org/api/?f=search&tz=Europe/Stockholm&s=${encodeURIComponent(titleWithEpisode(query))}`;
    const raw = await fetchJson(url, ctx);
    if (!isRecord(raw)) return [];
    const hits: TorrentHit[] = [];
    for (const [key, value] of Object.entries(raw)) {
      if (!isRecord(value) || !Array.isArray(value.downloads)) continue;
      if (query.type === "series" && query.episode !== undefined && value.episode !== undefined && Number(value.episode) !== query.episode) continue;
      const show = typeof value.show === "string" && value.show ? value.show : key;
      const episode = value.episode !== undefined ? String(value.episode) : "";
      const baseTitle = cleanText(episode ? `${show} - ${episode}` : key, 160);
      const pageUrl = typeof value.page === "string" && value.page ? `https://subsplease.org/shows/${encodeURIComponent(value.page)}/` : undefined;
      for (const download of value.downloads) {
        if (!isRecord(download) || typeof download.magnet !== "string") continue;
        const magnet = parseMagnetUri(download.magnet);
        if (!magnet) continue;
        const res = cleanText(download.res, 10);
        const title = res ? `${baseTitle} [${res}p]` : baseTitle;
        const size = /[?&]xl=(\d+)/i.exec(download.magnet)?.[1];
        const hit = makeHit(site, {
          title,
          infoHash: magnet.infoHash,
          size: size ? Number(size) : undefined,
          ...(pageUrl ? { pageUrl } : {}),
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  })();
}

const HTML_SPECS: Record<string, HtmlSpec> = {
  eztv: {
    searchUrls: (q) => [`https://eztvx.to/search/${encodeURIComponent(q)}`, `https://eztv.re/search/${encodeURIComponent(q)}`],
    rowSelector: "table tr",
    titleSelector: "td a[href*='/ep/']",
    linkPattern: /\/ep\/\d+/i,
  },
  rarbg: {
    searchUrls: (q) => [`https://rarbg.to/torrents.php?search=${encodeURIComponent(q)}`],
    rowSelector: "table.lista2t tbody tr",
    linkPattern: /\/torrent\//i,
    titleSelector: "a[href*='/torrent/']",
    sizeSelector: "td:nth-child(5)",
    seedersSelector: "td:nth-child(6)",
  },
  "1337x": {
    searchUrls: (q) => [`https://1337x.to/search/${encodeURIComponent(q)}/1/`],
    rowSelector: ".table-list tbody tr",
    linkSelector: "a[href^='/torrent/']",
    linkPattern: /\/torrent\//i,
    seedersSelector: "td.coll-2",
    sizeSelector: "td.coll-4",
  },
  ext: {
    searchUrls: (q) => [`https://ext.to/search/?q=${encodeURIComponent(q)}`, `https://ext.to/search/${encodeURIComponent(q)}/`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
    sizeSelector: "td:nth-child(3)",
    seedersSelector: "td:nth-child(4)",
  },
  kickasstorrents: {
    searchUrls: (q) => [`https://kickasstorrents.to/usearch/${encodeURIComponent(q)}/`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
    magnetSelector: "a[title='Torrent magnet link'], a[href^='magnet:']",
    sizeSelector: "td[data-title='Size']",
    seedersSelector: "td[data-title='Seed']",
  },
  torrentgalaxy: {
    searchUrls: (q) => [
      `https://torrentgalaxy.io/torrents.php?search=${encodeURIComponent(q)}`,
      `https://torrentgalaxy.to/torrents.php?search=${encodeURIComponent(q)}`,
    ],
    rowSelector: ".tgxtable > div, table tbody tr",
    linkPattern: /\/torrent\//i,
  },
  uindex: {
    searchUrls: (q) => [`https://uindex.org/search.php?search=${encodeURIComponent(q)}`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
  },
  magnetdl: {
    searchUrls: (q) => [`https://magnetdl.homes/search/${encodeURIComponent(q)}/1/`],
    rowSelector: "table tbody tr",
    titleSelector: "td:nth-child(2)",
    magnetSelector: "a[href^='magnet:']",
    direct: true,
  },
  horriblesubs: {
    searchUrls: (q) => [`https://horriblesubs.info/?s=${encodeURIComponent(q)}`],
    rowSelector: "article, .search-result",
    linkPattern: /\/shows\//i,
  },
  anidex: {
    searchUrls: (q) => [`https://anidex.info/?q=${encodeURIComponent(q)}&s=seeders&o=desc`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
  },
  nekobt: {
    searchUrls: (q) => [`https://nekobt.to/search?q=${encodeURIComponent(q)}`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
  },
  rutracker: {
    searchUrls: (q) => [`https://rutracker.org/forum/tracker.php?nm=${encodeURIComponent(q)}`],
    rowSelector: "table.forumline tr",
    titleSelector: "a.topictitle",
    linkPattern: /viewtopic\.php\?t=\d+/i,
  },
  comando: {
    searchUrls: (q) => [`https://comando.la/page/1/?s=${encodeURIComponent(q)}`],
    rowSelector: "article",
    titleSelector: "h2",
    linkSelector: "h2 > a",
  },
  bludv: {
    searchUrls: (q) => [`https://bludv.xyz/?s=${encodeURIComponent(q)}`],
    rowSelector: "article",
    titleSelector: "h2, .entry-title",
    linkSelector: "h2 a, .entry-title a",
  },
  micoleaodublado: {
    searchUrls: (q) => [`https://micoleaodublado.com/?s=${encodeURIComponent(q)}`],
    rowSelector: "article",
    titleSelector: "h2",
    linkSelector: "h2 a",
  },
  torrent9: {
    searchUrls: (q) => [`https://www.torrent9.gg/search/${encodeURIComponent(q)}`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
    seedersSelector: "span.seed_ok",
  },
  ilcorsaronero: {
    searchUrls: (q) => [`https://www.ilcorsaronero.link/cerca/${encodeURIComponent(q)}`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
  },
  mejortorrent: {
    searchUrls: (q) => [`https://www.mejortorrent.wtf/buscar.php?q=${encodeURIComponent(q)}`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrents?\//i,
  },
  wolfmax4k: {
    searchUrls: (q) => [`https://www.wolfmax4k.com/?s=${encodeURIComponent(q)}`],
    rowSelector: "article",
    titleSelector: "h2, h3",
    linkSelector: "h2 a, h3 a",
    linkPattern: /\/pelicula\//i,
  },
  cinecalidad: {
    searchUrls: (q) => [`https://www.cinecalidad.lat/?s=${encodeURIComponent(q)}`],
    rowSelector: "article",
    titleSelector: "h2",
    linkSelector: "h2 a",
  },
  besttorrents: {
    searchUrls: (q) => [`https://www.besttorrents.pl/szukaj,${encodeURIComponent(q)}`],
    rowSelector: "table tbody tr",
    linkPattern: /\/torrent\//i,
  },
};

const ANIMETOSHO_SPEC: HtmlSpec = {
  searchUrls: (q) => [`https://animetosho.org/search?q=${encodeURIComponent(q)}`],
  rowSelector: ".home_list_entry",
  titleSelector: ".link a",
  linkSelector: ".link a",
  linkPattern: /\/view\//i,
  magnetSelector: "a[href^='magnet:']",
  sizeSelector: ".size",
  seedersSelector: "span[title^='Seeders']",
};

interface RawHtmlRow {
  title: string;
  link?: string;
  magnet?: { infoHash: string; name?: string };
  size?: number;
  seeders?: number;
}

function extractHtmlRows(html: string, pageUrl: string, spec: HtmlSpec): RawHtmlRow[] {
  let root: HTMLElement;
  try {
    root = parse(html);
  } catch {
    return [];
  }
  const rows: HTMLElement[] = spec.rowSelector
    ? (() => {
        try {
          return root.querySelectorAll(spec.rowSelector).slice(0, 60);
        } catch {
          return [];
        }
      })()
    : [];

  const out: RawHtmlRow[] = [];
  const pushRow = (elements: HTMLElement[], fallbackElement?: HTMLElement) => {
    const scope = fallbackElement ?? elements[0];
    if (!scope) return;
    let anchors: HTMLElement[] = [];
    try {
      anchors = spec.linkSelector ? scope.querySelectorAll(spec.linkSelector) : scope.querySelectorAll("a[href]");
    } catch {
      anchors = [];
    }
    if (spec.linkSelector) {
      // Some templates put the title outside the anchor or the anchor outside the row.
      if (anchors.length === 0 && fallbackElement) {
        try {
          anchors = fallbackElement.querySelectorAll("a[href]");
        } catch {
          anchors = [];
        }
      }
    }
    const anchor =
      anchors.find((a) => {
        const href = a.getAttribute("href") ?? "";
        if (spec.linkPattern) return spec.linkPattern.test(href);
        return !!resolveHttpUrl(href, pageUrl);
      }) ?? anchors.find((a) => !!resolveHttpUrl(a.getAttribute("href"), pageUrl));
    let link: string | undefined;
    if (anchor) {
      if (spec.linkPattern) {
        // Re-test with a non-global copy of the regex.
        const pattern = new RegExp(spec.linkPattern.source, spec.linkPattern.flags.replace("g", ""));
        if (pattern.test(anchor.getAttribute("href") ?? "")) link = resolveHttpUrl(anchor.getAttribute("href"), pageUrl);
      } else {
        link = resolveHttpUrl(anchor.getAttribute("href"), pageUrl);
      }
    }
    if (spec.direct && !link) link = pageUrl;
    if (!link && !spec.direct) return;

    let magnet: { infoHash: string; name?: string } | null = null;
    if (spec.magnetSelector) {
      try {
        const magnetEl = scope.querySelector(spec.magnetSelector);
        const href = magnetEl?.getAttribute("href");
        if (href) magnet = parseMagnetUri(href);
      } catch {
        // Invalid selector on this template; fall back to scanning the row.
      }
    }
    if (!magnet) {
      try {
        for (const a of scope.querySelectorAll("a[href^='magnet:']")) {
          magnet = parseMagnetUri(a.getAttribute("href") ?? "");
          if (magnet) break;
        }
      } catch {
        // ignore
      }
    }

    let title = selectorText(scope, spec.titleSelector);
    if (!title && anchor) title = cleanText(anchor.text ?? "", 180);
    if (!title && magnet?.name) title = cleanText(magnet.name, 180);
    if (!title || title.length < 2) return;

    const sizeText = selectorText(scope, spec.sizeSelector);
    const seedersText = selectorText(scope, spec.seedersSelector);
    const size = parseSizeBytes(sizeText) ?? parseSizeBytes(scope.text ?? "");
    const seeders = firstNumber(seedersText);
    out.push({ title, ...(link ? { link } : {}), ...(magnet ? { magnet } : {}), size, seeders });
  };

  if (rows.length > 0) {
    for (const row of rows) {
      pushRow([row], row);
      if (out.length >= PER_SITE_LIMIT * 2) break;
    }
  } else {
    let anchors: HTMLElement[] = [];
    try {
      anchors = root.querySelectorAll("a[href]");
    } catch {
      anchors = [];
    }
    const seen = new Set<string>();
    for (const anchor of anchors) {
      const href = anchor.getAttribute("href") ?? "";
      if (spec.linkPattern && !spec.linkPattern.test(href)) continue;
      const link = resolveHttpUrl(href, pageUrl);
      if (!link || seen.has(link)) continue;
      seen.add(link);
      const title = cleanText(anchor.text ?? "", 180);
      if (!title || title.length < 2) continue;
      out.push({ title, link, size: undefined, seeders: undefined });
      if (out.length >= PER_SITE_LIMIT * 2) break;
    }
  }
  return out;
}

async function searchHtmlSpec(site: TorrentSiteInfo, spec: HtmlSpec, query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  let rows: RawHtmlRow[] = [];
  for (const url of spec.searchUrls(queryText(query))) {
    try {
      const page = await fetchText(url, ctx);
      const extracted = extractHtmlRows(page.text, page.url, spec);
      if (extracted.length > 0) {
        rows = extracted;
        break;
      }
    } catch {
      // Try the next mirror or search path.
    }
  }
  if (rows.length === 0) return [];

  const hits: TorrentHit[] = [];
  const needDetails = rows.filter((row) => !row.magnet && row.link).slice(0, DETAIL_FETCH_LIMIT);
  const detailMagnets = new Map<string, { infoHash: string; name?: string }>();
  await Promise.all(
    needDetails.map(async (row) => {
      if (!row.link) return;
      try {
        const page = await fetchText(row.link, ctx);
        const parsed = magnetFromHtml(page.text);
        if (parsed) detailMagnets.set(row.link, parsed);
      } catch {
        // A missing detail page only drops this one result.
      }
    }),
  );

  const seen = new Set<string>();
  for (const row of rows) {
    const magnet = row.magnet ?? (row.link ? detailMagnets.get(row.link) : undefined);
    if (!magnet) continue;
    if (seen.has(magnet.infoHash)) continue;
    seen.add(magnet.infoHash);
    const title = row.title.length > 3 ? row.title : magnet.name ?? row.title;
    const hit = makeHit(site, {
      title,
      infoHash: magnet.infoHash,
      size: row.size,
      seeders: row.seeders,
      ...(row.link ? { pageUrl: row.link } : {}),
    });
    if (hit) hits.push(hit);
    if (hits.length >= PER_SITE_LIMIT) break;
  }
  return hits;
}

async function searchSite(site: TorrentSiteInfo, query: TorrentSearchQuery, ctx: SearchContext): Promise<TorrentHit[]> {
  if (site.id === "yts") return searchYts(query, ctx);
  if (site.id === "thepiratebay") return searchThePirateBay(query, ctx);
  if (site.id === "knaben") return searchKnaben(query, ctx);
  if (site.id === "nyaasi") return searchNyaaSi(query, ctx);
  if (site.id === "tokyotosho") return searchTokyoTosho(query, ctx);
  if (site.id === "rutor") return searchRutor(query, ctx);
  if (site.id === "animetosho") return searchHtmlSpec(site, ANIMETOSHO_SPEC, query, ctx);
  if (site.id === "bitsearch") return searchBitsearch(query, ctx);
  if (site.id === "torrentscsv") return searchTorrentsCsv(query, ctx);
  if (site.id === "limetorrents") return searchLimeTorrents(query, ctx);
  if (site.id === "therarbg") return searchTheRarbg(query, ctx);
  if (site.id === "btdig") return searchBtdig(query, ctx);
  if (site.id === "anirena") return searchAniRena(query, ctx);
  if (site.id === "subsplease") return searchSubsPlease(query, ctx);
  const spec = HTML_SPECS[site.id];
  if (!spec) return [];
  return searchHtmlSpec(site, spec, query, ctx);
}

const STOP_WORDS = new Set(["the", "a", "an", "of", "and", "in", "on", "for", "to"]);

function titleTokens(value: string): string[] {
  return searchTokens(value)
    .map((t) => t.toLowerCase())
    .filter((t) => !STOP_WORDS.has(t));
}

function relevant(query: TorrentSearchQuery, hit: TorrentHit): boolean {
  const wanted = titleTokens(query.title);
  if (wanted.length === 0) return true;
  const titleSet = new Set(titleTokens(hit.title));
  if (!wanted.every((token) => titleSet.has(token))) return false;
  // A film search with a year should not return a sequel with a different year.
  if (query.type !== "series" && query.year) {
    const years = [...hit.title.matchAll(/\b(19\d{2}|20\d{2})\b/g)].map((m) => Number(m[1]));
    if (years.length > 0 && !years.includes(query.year)) return false;
  }
  return true;
}

function scoreHit(query: TorrentSearchQuery, hit: TorrentHit): number {
  const seeders = Math.log1p(Math.max(0, hit.seeders ?? 0)) * 12;
  const qualityScores: Record<string, number> = { "4K": 18, "1080p": 12, "720p": 8, "480p": 4 };
  const quality = qualityScores[hit.quality] ?? 0;
  const episode = episodeCode(query);
  const episodeMatch = episode && hit.title.toUpperCase().includes(episode) ? 15 : 0;
  const yearMatch = query.year && hit.title.includes(String(query.year)) ? 10 : 0;
  return seeders + quality + episodeMatch + yearMatch;
}

export class TorrentIndexers implements TorrentSiteSearch {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly totalTimeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly enabled: readonly TorrentSiteInfo[];
  private readonly cache = new Map<string, CacheEntry<TorrentHit[]>>();

  constructor(options: TorrentIndexersOptions = {}) {
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    const requested = options.sites ? new Set(options.sites.map((s) => s.trim().toLowerCase()).filter(Boolean)) : null;
    this.enabled = requested ? TORRENT_SITES.filter((site) => requested.has(site.id.toLowerCase())) : TORRENT_SITES;
  }

  list(): readonly TorrentSiteInfo[] {
    return this.enabled;
  }

  async search(query: TorrentSearchQuery): Promise<TorrentHit[]> {
    const title = cleanText(query.title, 120);
    if (!title) return [];
    const normalized: TorrentSearchQuery = {
      title,
      year: parseYear(query.year),
      type: query.type === "series" ? "series" : "movie",
      ...(query.season ? { season: query.season } : {}),
      ...(query.episode ? { episode: query.episode } : {}),
    };
    const cacheKey = JSON.stringify({
      title: normalized.title.toLowerCase(),
      year: normalized.year ?? null,
      type: normalized.type,
      season: normalized.season ?? null,
      episode: normalized.episode ?? null,
      sites: this.enabled.map((s) => s.id),
    });
    if (this.cacheTtlMs > 0) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expires > Date.now()) return cached.value.map((h) => ({ ...h }));
    }
    if (this.enabled.length === 0) return [];

    const ctx: SearchContext = {
      fetchImpl: this.fetchImpl,
      deadline: Date.now() + this.totalTimeoutMs,
      timeoutMs: this.timeoutMs,
    };
    const settled = await Promise.allSettled(this.enabled.map((site) => searchSite(site, normalized, ctx)));
    const all: TorrentHit[] = [];
    for (const result of settled) {
      if (result.status === "fulfilled") all.push(...result.value);
    }

    const byHash = new Map<string, TorrentHit>();
    for (const hit of all) {
      if (!relevant(normalized, hit)) continue;
      const existing = byHash.get(hit.infoHash);
      if (!existing || (hit.seeders ?? 0) > (existing.seeders ?? 0)) byHash.set(hit.infoHash, hit);
    }
    const siteOrder = new Map(this.enabled.map((site, index) => [site.id, index]));
    const hits = [...byHash.values()]
      .sort((a, b) => {
        const diff = scoreHit(normalized, b) - scoreHit(normalized, a);
        if (Math.abs(diff) > 0.001) return diff;
        const ai = siteOrder.get(a.siteId) ?? 999;
        const bi = siteOrder.get(b.siteId) ?? 999;
        return ai - bi || a.title.localeCompare(b.title);
      })
      .slice(0, MAX_RESULTS);

    if (this.cache.size >= MAX_CACHED_QUERIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    if (this.cacheTtlMs > 0) this.cache.set(cacheKey, { value: hits.map((h) => ({ ...h })), expires: Date.now() + this.cacheTtlMs });
    return hits;
  }
}

/** Turn indexer hits into Stremio stream objects served by this add-on. */
export function buildSiteStreams(
  hits: readonly TorrentHit[],
  baseUrl: string,
  options: { season?: number; episode?: number; limit?: number } = {},
): StreamObject[] {
  const base = baseUrl.replace(/\/+$/, "");
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  const streams: StreamObject[] = [];
  const seen = new Set<string>();
  for (const hit of hits) {
    if (seen.has(hit.infoHash)) continue;
    seen.add(hit.infoHash);
    const filename = hit.title;
    const params = new URLSearchParams();
    if (hit.title) params.set("dn", hit.title.slice(0, 180));
    if (options.season) params.set("s", String(options.season));
    if (options.episode) params.set("e", String(options.episode));
    const query = params.toString();
    streams.push({
      name: `${hit.siteName}\n${hit.quality}`,
      title: `${filename}\n${formatSize(hit.size)} · ${hit.quality} · BitTorrent · ${hit.siteName}${
        hit.seeders !== undefined ? ` · ${hit.seeders} seeds` : ""
      }`,
      url: `${base}/torrent/magnet/${hit.infoHash}${query ? `?${query}` : ""}`,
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
        container: /\.(mp4|m4v|webm|mkv|mov|avi|ogv|ts)$/i.exec(filename)?.[1]?.toLowerCase() ?? "torrent",
        sourceName: hit.siteName,
      },
    });
    if (streams.length >= limit) break;
  }
  return streams;
}
