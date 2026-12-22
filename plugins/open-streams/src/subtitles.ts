// Subtitles for items in the add-on's catalogs.
//
// Stremio and Torrentio do not embed a subtitle database in the stream add-on.
// Stremio asks every installed add-on that declares the `subtitles` resource
// for subtitle files for the selected film or episode; its official
// OpenSubtitles v3 add-on resolves the title through Stremio's Cinemeta
// catalog and then fetches tracks from OpenSubtitles. This module does the
// same lookup for the add-on's Internet Archive and custom-page ids and
// returns the same Stremio subtitle objects: `id`, `url`, `lang` and an
// optional `label`.

import { USER_AGENT, parseYear } from "./archive.js";

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
const OPENSUBTITLES_BASE = "https://opensubtitles-v3.strem.io";
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CACHE_TTL_MS = 10 * 60_000;
const CINEMETA_CACHE_TTL_MS = 30 * 60_000;
const MAX_SUBTITLES = 200;
const MAX_CACHE_ENTRIES = 80;

export interface SubtitleObject {
  id: string;
  url: string;
  lang: string;
  label?: string;
}

export interface SubtitleRequest {
  type: "movie" | "series";
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  imdbId?: string;
  videoHash?: string;
  videoSize?: number;
  filename?: string;
}

export interface SubtitleSearch {
  search(request: SubtitleRequest): Promise<SubtitleObject[]>;
}

export interface OpenSubtitlesOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
  cinemetaBase?: string;
  opensubtitlesBase?: string;
}

interface CacheEntry<T> {
  value: T;
  expires: number;
}

interface MetaCandidate {
  id?: unknown;
  name?: unknown;
  releaseInfo?: unknown;
  type?: unknown;
}

function remember<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + ttlMs });
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function titleWords(value: string): string[] {
  const normalized = value
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
  return normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
}

function titleKey(value: string): string {
  return titleWords(value).join(" ");
}

function withoutTrailingYear(value: string): string {
  return value
    .replace(/\s*[\(\[]\s*(?:18|19|20|21)\d{2}\s*[\)\]]\s*$/g, "")
    .replace(/\s+(?:18|19|20|21)\d{2}\s*$/g, "")
    .trim();
}

function chooseMeta(metas: unknown[], title: string, year: number | undefined): string | null {
  const wanted = titleWords(withoutTrailingYear(title));
  const wantedKey = wanted.join(" ");
  if (wanted.length === 0) return null;
  let best: { id: string; score: number } | null = null;
  for (let index = 0; index < metas.length; index++) {
    const meta = metas[index] as MetaCandidate;
    if (!meta || typeof meta.id !== "string" || !/^tt\d{5,10}$/.test(meta.id)) continue;
    const name = typeof meta.name === "string" ? meta.name : "";
    const words = titleWords(name);
    if (words.length === 0) continue;
    const key = words.join(" ");
    let score = 0;
    if (key === wantedKey) score += 100;
    else {
      const set = new Set(words);
      const covered = wanted.filter((word) => set.has(word)).length;
      const coverage = covered / wanted.length;
      if (coverage < 0.75) continue;
      const extra = words.filter((word) => !wanted.includes(word)).length;
      score += Math.round(coverage * 50) - extra * 8;
    }
    const metaYear = parseYear(typeof meta.releaseInfo === "string" ? meta.releaseInfo : "");
    if (year && metaYear === year) score += 30;
    else if (year && metaYear && metaYear !== year) score -= 12;
    score -= index * 0.01;
    if (score > 0 && (!best || score > best.score)) best = { id: meta.id, score };
  }
  return best?.id ?? null;
}

function safeSubtitleUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(".strem.io") && host !== "strem.io") return null;
  return url.href;
}

function subtitleLabel(item: Record<string, unknown>, lang: string): string | undefined {
  const release = [item.movieReleaseName, item.subtitleFileName, item.releaseGroup]
    .map((value) => cleanText(value, 96))
    .find(Boolean);
  if (!release) return undefined;
  return cleanText(`${lang} · ${release}`, 110) || undefined;
}

export class OpenSubtitles implements SubtitleSearch {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly cinemetaBase: string;
  private readonly opensubtitlesBase: string;
  private readonly metaCache = new Map<string, CacheEntry<string | null>>();
  private readonly subtitleCache = new Map<string, CacheEntry<SubtitleObject[]>>();

  constructor(options: OpenSubtitlesOptions = {}) {
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.cinemetaBase = (options.cinemetaBase ?? CINEMETA_BASE).replace(/\/+$/, "");
    this.opensubtitlesBase = (options.opensubtitlesBase ?? OPENSUBTITLES_BASE).replace(/\/+$/, "");
  }

  private async fetchJson(url: string): Promise<unknown> {
    const response = await this.fetchImpl(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json,text/plain;q=0.8,*/*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const length = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new Error("response too large");
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_RESPONSE_BYTES) throw new Error("response too large");
    const text = new TextDecoder("utf-8").decode(buffer);
    return JSON.parse(text) as unknown;
  }

  private async resolveImdbId(type: "movie" | "series", title: string, year: number | undefined): Promise<string | null> {
    const cleanTitle = cleanText(withoutTrailingYear(title), 120);
    if (!cleanTitle) return null;
    const key = `${type}|${titleKey(cleanTitle)}|${year ?? ""}`;
    const cached = this.metaCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const url = `${this.cinemetaBase}/catalog/${type}/top/search=${encodeURIComponent(cleanTitle)}.json`;
    const raw = await this.fetchJson(url);
    const metas = raw && typeof raw === "object" && Array.isArray((raw as { metas?: unknown }).metas) ? (raw as { metas: unknown[] }).metas : [];
    const imdbId = chooseMeta(metas, cleanTitle, year);
    remember(this.metaCache, key, imdbId, CINEMETA_CACHE_TTL_MS);
    return imdbId;
  }

  async search(request: SubtitleRequest): Promise<SubtitleObject[]> {
    const type: "movie" | "series" = request.type === "series" ? "series" : "movie";
    const title = cleanText(request.title, 160);
    if (!title) return [];
    const explicitImdb = typeof request.imdbId === "string" && /^tt\d{5,10}$/.test(request.imdbId.trim()) ? request.imdbId.trim() : "";
    const season = Number.isInteger(request.season) && (request.season ?? -1) >= 0 ? request.season : undefined;
    const episode = Number.isInteger(request.episode) && (request.episode ?? -1) >= 0 ? request.episode : undefined;
    const cacheKey = JSON.stringify({
      type,
      title: title.toLowerCase(),
      year: request.year ?? null,
      season: season ?? null,
      episode: episode ?? null,
      imdbId: explicitImdb || null,
      videoHash: request.videoHash ?? null,
      videoSize: request.videoSize ?? null,
      filename: request.filename ?? null,
    });
    if (this.cacheTtlMs > 0) {
      const cached = this.subtitleCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) return cached.value.map((subtitle) => ({ ...subtitle }));
    }

    const imdbId = explicitImdb || (await this.resolveImdbId(type, title, request.year));
    if (!imdbId) return [];
    if (type === "series" && (season === undefined || episode === undefined)) return [];

    const baseId = type === "series" ? `${imdbId}:${season}:${episode}` : imdbId;
    const extras: string[] = [];
    if (request.videoHash) extras.push(`videoHash=${encodeURIComponent(cleanText(request.videoHash, 80))}`);
    if (request.videoSize && Number.isFinite(request.videoSize) && request.videoSize > 0) {
      extras.push(`videoSize=${Math.round(request.videoSize)}`);
    }
    if (request.filename) extras.push(`filename=${encodeURIComponent(cleanText(request.filename, 200))}`);
    const extraPath = extras.length > 0 ? `/${extras.join("&")}` : "";
    const url = `${this.opensubtitlesBase}/subtitles/${type}/${baseId}${extraPath}.json`;
    const raw = await this.fetchJson(url);
    const rows =
      raw && typeof raw === "object" && Array.isArray((raw as { subtitles?: unknown }).subtitles)
        ? (raw as { subtitles: unknown[] }).subtitles
        : [];
    const subtitles: SubtitleObject[] = [];
    const seenIds = new Set<string>();
    const seenUrls = new Set<string>();
    for (const row of rows) {
      if (!isRecord(row)) continue;
      const subtitleUrl = safeSubtitleUrl(row.url);
      if (!subtitleUrl || seenUrls.has(subtitleUrl)) continue;
      const lang = cleanText(row.lang ?? row.SubLanguageID ?? "und", 20).toLowerCase() || "und";
      const rawId = cleanText(row.id, 80);
      let id = rawId ? `os:${rawId}` : `os:${subtitles.length + 1}`;
      if (seenIds.has(id)) id = `${id}:${subtitles.length + 1}`;
      seenIds.add(id);
      seenUrls.add(subtitleUrl);
      const label = subtitleLabel(row, lang);
      subtitles.push({ id, url: subtitleUrl, lang, ...(label ? { label } : {}) });
      if (subtitles.length >= MAX_SUBTITLES) break;
    }
    if (this.cacheTtlMs > 0) remember(this.subtitleCache, cacheKey, subtitles.map((subtitle) => ({ ...subtitle })), this.cacheTtlMs);
    return subtitles;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
