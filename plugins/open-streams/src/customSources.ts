// User-defined pages to scrape.
//
// A user can add a small recipe: a page URL (optionally with {search} and
// {page} placeholders) and a handful of CSS selectors that say where the
// title, poster, item link and playable video links live. The add-on turns
// each recipe into a catalog, scrapes the page on demand and hands the
// results back in the same Stremio shapes as the Internet Archive catalogs.
//
// The recipe belongs to the user. Keep to sites whose terms and content the
// user has the right to use.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { USER_AGENT, extensionOf, parseYear, searchTokens } from "./archive.js";
import {
  cleanText,
  qualityLabel,
  type CatalogResponse,
  type MetaDetail,
  type MetaPreview,
  type StreamObject,
  type StreamsResponse,
} from "./protocol.js";

export const CUSTOM_ID_PREFIX = "cs:";
export const CUSTOM_CATALOG_PREFIX = "custom-";

const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SELECTOR_FIELDS = [
  "itemSelector",
  "titleSelector",
  "linkSelector",
  "posterSelector",
  "descriptionSelector",
  "yearSelector",
  "streamSelector",
] as const;
const MAX_SELECTOR_LENGTH = 200;
const MAX_REGEX_LENGTH = 500;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
const MAX_STREAMS = 20;
const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "webm", "mkv", "mov", "ogv", "avi", "mpg", "mpeg", "ts", "m3u8", "mpd"]);
const ATTRIBUTE_ORDER = ["src", "href", "data-src", "data-file", "data-video", "data-url", "data-mp4", "data-hd", "content"];

export type CustomSourceErrorCode = "invalid" | "not_found" | "upstream" | "conflict";

export class CustomSourceError extends Error {
  constructor(
    message: string,
    readonly code: CustomSourceErrorCode,
  ) {
    super(message);
    this.name = "CustomSourceError";
  }
}

export interface CustomSource {
  /** Short id used in catalog, meta and stream URLs. */
  id: string;
  name: string;
  /** Only films are supported for now. */
  type: "movie";
  /**
   * The list page (or a single item page when `itemSelector` is omitted).
   * `{search}` is replaced with the encoded search text and `{page}` with a
   * 1-based page number when present.
   */
  url: string;
  /** CSS selector for one item in the list. Omit to treat the whole page as one item. */
  itemSelector?: string;
  titleSelector?: string;
  linkSelector?: string;
  posterSelector?: string;
  descriptionSelector?: string;
  yearSelector?: string;
  /** CSS selector for elements that carry playable video URLs. */
  streamSelector?: string;
  /** Attribute to read from `streamSelector` elements (defaults to src/href/data-*). */
  streamAttribute?: string;
  /** Regular expression over the page HTML; group 1 (or the whole match) is the URL. */
  streamRegex?: string;
}

export interface ScrapeCatalogParams {
  search?: string;
  skip?: number;
  rows?: number;
}

export interface SourcePreview {
  source: CustomSource;
  items: MetaPreview[];
  streams: StreamObject[];
  streamError?: string;
}

export interface CustomSourcesOptions {
  filePath?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function plainText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function slugifySourceId(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
    .replace(/-+$/g, "");
  return slug || "page";
}

function expandUrlTemplate(template: string): string {
  const names = [...template.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
  for (const name of names) {
    if (name !== "search" && name !== "page") {
      throw new CustomSourceError(`unknown placeholder {${name}} in the page URL (only {search} and {page} are supported)`, "invalid");
    }
  }
  return template.replace(/\{search\}/g, "test").replace(/\{page\}/g, "1");
}

function validateHttpUrl(value: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CustomSourceError(`${label} is not a valid URL`, "invalid");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CustomSourceError(`${label} must start with http:// or https://`, "invalid");
  }
  if (url.username || url.password) {
    throw new CustomSourceError(`${label} must not contain a user name or password`, "invalid");
  }
  if (!url.hostname) throw new CustomSourceError(`${label} has no host name`, "invalid");
  return url;
}

function validateSelectors(selector: string, field: string): string {
  const value = selector.trim();
  if (value.length > MAX_SELECTOR_LENGTH) {
    throw new CustomSourceError(`"${field}" is too long (at most ${MAX_SELECTOR_LENGTH} characters)`, "invalid");
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new CustomSourceError(`"${field}" must not contain control characters`, "invalid");
  }
  try {
    parse("<div></div>").querySelectorAll(value);
  } catch {
    throw new CustomSourceError(`"${field}" is not a valid CSS selector`, "invalid");
  }
  return value;
}

/** Check and tidy one source recipe from a config file or the HTTP API. */
export function normalizeSource(input: unknown, options: { id?: string } = {}): CustomSource {
  if (!isRecord(input)) throw new CustomSourceError("a source must be a JSON object", "invalid");

  const name = plainText(input.name, 64);
  if (!name) throw new CustomSourceError('a source needs a "name"', "invalid");

  const nameForId = typeof input.name === "string" ? input.name : name;
  let id = options.id ?? (typeof input.id === "string" ? input.id.trim() : "");
  if (!id) id = slugifySourceId(nameForId);
  if (!SOURCE_ID_PATTERN.test(id)) {
    throw new CustomSourceError('"id" must be 1-40 lowercase letters, digits or hyphens and start with a letter or digit', "invalid");
  }

  const type = input.type === undefined || input.type === "" ? "movie" : input.type;
  if (type !== "movie") throw new CustomSourceError('"type" must be "movie" (series are not supported for custom pages yet)', "invalid");

  const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
  if (!rawUrl) throw new CustomSourceError('a source needs a "url"', "invalid");
  if (rawUrl.length > 2048) throw new CustomSourceError('"url" is too long', "invalid");
  if (/[\u0000-\u001f\u007f]/.test(rawUrl)) throw new CustomSourceError('"url" must not contain control characters', "invalid");
  const schemeEnd = rawUrl.indexOf("://");
  const hostPart = (schemeEnd >= 0 ? rawUrl.slice(schemeEnd + 3) : rawUrl).split(/[/?#]/)[0] ?? "";
  if (/[{}]/.test(hostPart)) throw new CustomSourceError("placeholders may only be used in the URL path or query", "invalid");
  validateHttpUrl(expandUrlTemplate(rawUrl), '"url"');

  const source: CustomSource = { id, name, type: "movie", url: rawUrl };

  for (const field of SELECTOR_FIELDS) {
    const raw = input[field];
    if (raw === undefined || raw === null || raw === "") continue;
    if (typeof raw !== "string") throw new CustomSourceError(`"${field}" must be a CSS selector string`, "invalid");
    const value = raw.trim();
    if (!value) continue;
    source[field] = validateSelectors(value, field);
  }

  if (input.streamAttribute !== undefined && input.streamAttribute !== null && input.streamAttribute !== "") {
    if (typeof input.streamAttribute !== "string") throw new CustomSourceError('"streamAttribute" must be a string', "invalid");
    const attribute = input.streamAttribute.trim().toLowerCase();
    if (!/^[a-z][a-z0-9:-]{0,30}$/.test(attribute)) {
      throw new CustomSourceError('"streamAttribute" is not a valid attribute name', "invalid");
    }
    source.streamAttribute = attribute;
  }

  if (input.streamRegex !== undefined && input.streamRegex !== null && input.streamRegex !== "") {
    if (typeof input.streamRegex !== "string") throw new CustomSourceError('"streamRegex" must be a regular expression string', "invalid");
    const regex = input.streamRegex.trim();
    if (regex.length > MAX_REGEX_LENGTH) throw new CustomSourceError(`"streamRegex" is too long (at most ${MAX_REGEX_LENGTH} characters)`, "invalid");
    if (/[\u0000-\u001f\u007f]/.test(regex)) throw new CustomSourceError('"streamRegex" must not contain control characters', "invalid");
    try {
      new RegExp(regex, "gi");
    } catch (e) {
      throw new CustomSourceError(`"streamRegex" is not a valid regular expression: ${errorMessage(e)}`, "invalid");
    }
    source.streamRegex = regex;
  }

  return source;
}

export function customCatalogId(sourceId: string): string {
  return `${CUSTOM_CATALOG_PREFIX}${sourceId}`;
}

export function customItemId(sourceId: string, pageUrl: string): string {
  return `${CUSTOM_ID_PREFIX}${sourceId}:${Buffer.from(pageUrl, "utf8").toString("base64url")}`;
}

export function parseCustomItemId(itemId: string): { sourceId: string; pageUrl: string } | null {
  if (!itemId.startsWith(CUSTOM_ID_PREFIX)) return null;
  const rest = itemId.slice(CUSTOM_ID_PREFIX.length);
  const colon = rest.indexOf(":");
  if (colon <= 0) return null;
  const sourceId = rest.slice(0, colon);
  const encoded = rest.slice(colon + 1);
  if (!SOURCE_ID_PATTERN.test(sourceId) || !encoded) return null;
  let pageUrl: string;
  try {
    pageUrl = Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!pageUrl) return null;
  return { sourceId, pageUrl };
}

export function defaultSourcesFile(): string {
  const fromEnv = process.env.KINORA_ADDON_SOURCES?.trim();
  if (fromEnv) return fromEnv;
  if (process.platform === "win32" && process.env.APPDATA) return join(process.env.APPDATA, "kinora-open-streams", "sources.json");
  const base = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(base, "kinora-open-streams", "sources.json");
}

function siteKey(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return `${url.protocol}//${host}:${port}`;
}

function sourceSiteKey(source: CustomSource): string {
  return siteKey(validateHttpUrl(expandUrlTemplate(source.url), '"url"'));
}

/** Whether a page URL belongs to the same site as the source recipe. */
export function pageBelongsToSource(source: CustomSource, pageUrl: string): URL | null {
  let url: URL;
  try {
    url = validateHttpUrl(pageUrl, "item URL");
  } catch {
    return null;
  }
  return siteKey(url) === sourceSiteKey(source) ? url : null;
}

function resolveHttpUrl(value: string | undefined, baseUrl: string): string | null {
  if (!value) return null;
  const candidate = value.trim().replace(/\\\//g, "/");
  if (!candidate || /^(javascript|data|mailto|tel|blob):/i.test(candidate)) return null;
  try {
    const url = new URL(candidate, baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function selectAll(scope: HTMLElement, selector: string): HTMLElement[] {
  try {
    return scope.querySelectorAll(selector);
  } catch {
    return [];
  }
}

function selectOne(scope: HTMLElement, selector: string): HTMLElement | null {
  try {
    return scope.querySelector(selector) ?? (scope.matches(selector) ? scope : null);
  } catch {
    return null;
  }
}

function metaContent(root: HTMLElement, names: string[]): string {
  for (const name of names) {
    for (const el of selectAll(root, `meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`)) {
      const content = el.getAttribute("content")?.trim();
      if (content) return content;
    }
  }
  return "";
}

function firstText(scope: HTMLElement, selectors: string[]): string {
  for (const selector of selectors) {
    const el = selectOne(scope, selector);
    const text = el?.text?.trim();
    if (text) return text;
  }
  return "";
}

function imageUrlFromElement(el: HTMLElement, baseUrl: string): string | null {
  for (const attribute of ["src", "data-src", "data-lazy-src", "data-original", "data-url", "srcset"]) {
    const value = el.getAttribute(attribute);
    if (!value) continue;
    const first = (attribute === "srcset" ? value.split(",")[0]?.trim() ?? "" : value).split(/\s+/)[0];
    const url = resolveHttpUrl(first, baseUrl);
    if (url) return url;
  }
  const style = el.getAttribute("style") ?? "";
  const fromStyle = /url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(style);
  if (fromStyle?.[1]) return resolveHttpUrl(fromStyle[1], baseUrl);
  return null;
}

function posterFor(scope: HTMLElement, source: CustomSource, pageUrl: string): string | null {
  if (source.posterSelector) {
    const el = selectOne(scope, source.posterSelector);
    if (el) {
      const found = imageUrlFromElement(el, pageUrl);
      if (found) return found;
    }
  }
  return null;
}

function elementLink(el: HTMLElement, source: CustomSource, pageUrl: string): string | null {
  const anchor = source.linkSelector
    ? selectOne(el, source.linkSelector)
    : el.tagName === "A" && el.getAttribute("href")
      ? el
      : selectOne(el, "a[href]");
  if (!anchor) return null;
  const href = anchor.getAttribute("href") ?? anchor.getAttribute("data-href");
  return resolveHttpUrl(href, pageUrl);
}

function itemTitle(el: HTMLElement, source: CustomSource, fallback: string): string {
  if (source.titleSelector) {
    const found = selectOne(el, source.titleSelector)?.text?.trim();
    if (found) return cleanText(found, 160);
  }
  const heading = firstText(el, ["h1", "h2", "h3", "h4", "h5"]);
  if (heading) return cleanText(heading, 160);
  const imgAlt = selectOne(el, "img[alt]")?.getAttribute("alt")?.trim();
  if (imgAlt) return cleanText(imgAlt, 160);
  const anchorText = firstText(el, ["a"]);
  if (anchorText) return cleanText(anchorText, 160);
  return cleanText(el.text, 160) || cleanText(fallback, 160) || "Untitled";
}

function parsePage(html: string): HTMLElement {
  try {
    return parse(html);
  } catch (e) {
    throw new CustomSourceError(`the page could not be read as HTML: ${errorMessage(e)}`, "upstream");
  }
}

interface PageResult {
  html: string;
  url: string;
}

interface CacheEntry<T> {
  value: T;
  expires: number;
}

function remember<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number, maxEntries: number) {
  if (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expires: Date.now() + ttlMs });
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;|&#0*38;|&#x0*26;/gi, "&")
    .replace(/&quot;|&#0*34;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\\\//g, "/");
}

function isVideoUrl(url: string): boolean {
  try {
    const path = new URL(url).pathname.toLowerCase();
    return VIDEO_EXTENSIONS.has(extensionOf(path));
  } catch {
    return false;
  }
}

function streamFilename(url: URL): string {
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  if (!last) return url.hostname || "stream";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function buildMetaPreview(source: CustomSource, id: string, input: {
  name: string;
  poster: string | null;
  description: string;
  year?: number;
}): MetaPreview {
  const preview: MetaPreview = {
    id,
    type: "movie",
    name: input.name,
    poster: input.poster ?? "",
    description: input.description || undefined,
    releaseInfo: input.year ? String(input.year) : undefined,
    posterShape: "poster",
    behaviorHints: { defaultVideoId: id },
  };
  if (input.poster) preview.background = input.poster;
  return preview;
}

function matchSearch(name: string, description: string, year: string | undefined, search: string): boolean {
  const tokens = searchTokens(search).map((t) => t.toLowerCase());
  if (tokens.length === 0) return true;
  const haystack = `${name} ${description} ${year ?? ""}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

interface RawStreamCandidate {
  url: string;
  hint: string;
}

function collectStreamCandidates(root: HTMLElement, html: string, source: CustomSource, pageUrl: string): RawStreamCandidate[] {
  const out: RawStreamCandidate[] = [];
  const seen = new Set<string>();
  const add = (value: string | undefined, hint: string, checkVideo: boolean) => {
    const url = resolveHttpUrl(value, pageUrl);
    if (!url || seen.has(url)) return;
    if (checkVideo && !isVideoUrl(url)) return;
    seen.add(url);
    out.push({ url, hint });
    return out.length >= MAX_STREAMS;
  };

  if (source.streamSelector) {
    for (const el of selectAll(root, source.streamSelector).slice(0, 1000)) {
      const hint = `${el.text ?? ""} ${el.getAttribute("title") ?? ""} ${el.getAttribute("aria-label") ?? ""}`.trim().slice(0, 200);
      if (source.streamAttribute) {
        add(el.getAttribute(source.streamAttribute), hint, false);
      } else {
        for (const attribute of ATTRIBUTE_ORDER) {
          const value = el.getAttribute(attribute);
          if (value && resolveHttpUrl(value, pageUrl)) {
            add(value, hint, false);
            break;
          }
        }
      }
      if (out.length >= MAX_STREAMS) break;
    }
  }

  if (source.streamRegex && out.length < MAX_STREAMS) {
    let regex: RegExp;
    try {
      regex = new RegExp(source.streamRegex, "gi");
    } catch {
      regex = /$^/g;
    }
    for (const text of [html, decodeEntities(html)]) {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(text)) !== null) {
        if (match[0] === "") {
          regex.lastIndex++;
          continue;
        }
        const raw = (match[1] ?? match[0]).trim().replace(/[),.;]+$/, "");
        add(raw, "", false);
        if (out.length >= MAX_STREAMS) break;
      }
      if (out.length >= MAX_STREAMS) break;
    }
  }

  if (!source.streamSelector && !source.streamRegex) {
    const elements = selectAll(root, "[src], [href], [data-src], [data-file], [data-video], [data-url]");
    for (const el of elements.slice(0, 4000)) {
      const hint = `${el.text ?? ""} ${el.getAttribute("title") ?? ""}`.trim().slice(0, 200);
      for (const attribute of ATTRIBUTE_ORDER) {
        const value = el.getAttribute(attribute);
        if (value && resolveHttpUrl(value, pageUrl)) {
          add(value, hint, true);
          break;
        }
      }
      if (out.length >= MAX_STREAMS) break;
    }
  }

  if (!source.streamSelector && !source.streamRegex && out.length < MAX_STREAMS) {
    const pattern = /https?:\\?\/\\?\/[^\s"'<>]+?\.(?:mp4|m4v|webm|mkv|mov|ogv|avi|m3u8|mpd)(?:\?[^\s"'<>]*)?/gi;
    for (const text of [html, decodeEntities(html)]) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        add(match[0], "", true);
        if (out.length >= MAX_STREAMS) break;
      }
      if (out.length >= MAX_STREAMS) break;
    }
  }

  return out;
}

export function buildCustomStreams(source: CustomSource, candidates: RawStreamCandidate[]): StreamsResponse {
  const streams: StreamObject[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate.url)) continue;
    seen.add(candidate.url);
    let url: URL;
    try {
      url = new URL(candidate.url);
    } catch {
      continue;
    }
    const filename = streamFilename(url);
    const quality = qualityLabel(undefined, `${filename} ${candidate.hint}`);
    const container = extensionOf(filename);
    streams.push({
      name: `${source.name}\n${quality}`,
      title: `${filename}\n${quality} · HTTPS · ${source.name}`,
      url: candidate.url,
      behaviorHints: {
        filename,
        bingeGroup: `custom-${source.id}-${quality}`,
      },
      "x-kinora": {
        kind: "direct",
        quality,
        filename,
        container,
        sourceName: source.name,
      },
    });
  }
  return { streams, cacheMaxAge: 300 };
}

export class CustomSources {
  readonly filePath?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly pageCache = new Map<string, CacheEntry<PageResult>>();
  private sources: CustomSource[] = [];

  constructor(options: CustomSourcesOptions = {}) {
    this.filePath = options.filePath;
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.sources = this.load();
  }

  private load(): CustomSource[] {
    if (!this.filePath || !existsSync(this.filePath)) return [];
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(this.filePath, "utf8")) as unknown;
    } catch (e) {
      console.error(`[open-streams] could not read custom sources from ${this.filePath}: ${errorMessage(e)}`);
      return [];
    }
    const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.sources) ? raw.sources : null;
    if (!list) {
      console.error(`[open-streams] ${this.filePath} has no "sources" list`);
      return [];
    }
    const out: CustomSource[] = [];
    const seen = new Set<string>();
    for (const entry of list) {
      try {
        const source = normalizeSource(entry);
        if (seen.has(source.id)) {
          console.error(`[open-streams] duplicate custom source id "${source.id}" ignored`);
          continue;
        }
        seen.add(source.id);
        out.push(source);
      } catch (e) {
        console.error(`[open-streams] ignored an invalid custom source: ${errorMessage(e)}`);
      }
    }
    return out;
  }

  private save() {
    if (!this.filePath) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const temp = `${this.filePath}.tmp-${process.pid}`;
      writeFileSync(temp, `${JSON.stringify({ sources: this.sources }, null, 2)}\n`, "utf8");
      renameSync(temp, this.filePath);
    } catch (e) {
      throw new CustomSourceError(`could not save the sources file: ${errorMessage(e)}`, "upstream");
    }
  }

  list(): CustomSource[] {
    return this.sources.map((s) => ({ ...s }));
  }

  get(id: string): CustomSource | undefined {
    return this.sources.find((s) => s.id === id);
  }

  add(input: unknown): CustomSource {
    const record = isRecord(input) ? input : {};
    const explicitId = typeof record.id === "string" && record.id.trim() !== "";
    const source = normalizeSource(input);
    if (this.get(source.id)) {
      if (explicitId) throw new CustomSourceError(`a source with id "${source.id}" already exists`, "conflict");
      let n = 2;
      while (this.get(`${source.id}-${n}`)) n++;
      source.id = `${source.id}-${n}`;
    }
    this.sources.push(source);
    this.save();
    return { ...source };
  }

  update(id: string, input: unknown): CustomSource {
    const index = this.sources.findIndex((s) => s.id === id);
    if (index < 0) throw new CustomSourceError(`there is no source with id "${id}"`, "not_found");
    const source = normalizeSource(input, { id });
    this.sources[index] = source;
    this.save();
    return { ...source };
  }

  remove(id: string): boolean {
    const index = this.sources.findIndex((s) => s.id === id);
    if (index < 0) return false;
    this.sources.splice(index, 1);
    this.save();
    return true;
  }

  private async fetchPage(url: string): Promise<PageResult> {
    if (this.cacheTtlMs > 0) {
      const cached = this.pageCache.get(url);
      if (cached && cached.expires > Date.now()) return cached.value;
    }
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.5" },
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new CustomSourceError(`could not reach the page: ${errorMessage(e)}`, "upstream");
    }
    if (response.status === 404) throw new CustomSourceError("the page answered 404", "not_found");
    if (!response.ok) throw new CustomSourceError(`the page answered ${response.status}`, "upstream");
    const length = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(length) && length > MAX_PAGE_BYTES) throw new CustomSourceError("the page is too large to scrape", "upstream");
    let buffer: ArrayBuffer;
    try {
      buffer = await response.arrayBuffer();
    } catch (e) {
      throw new CustomSourceError(`the page could not be read: ${errorMessage(e)}`, "upstream");
    }
    if (buffer.byteLength > MAX_PAGE_BYTES) throw new CustomSourceError("the page is too large to scrape", "upstream");
    const finalUrl = response.url || url;
    validateHttpUrl(finalUrl, "the page URL");
    const value: PageResult = { html: new TextDecoder("utf-8").decode(buffer), url: finalUrl };
    if (this.cacheTtlMs > 0) remember(this.pageCache, url, value, this.cacheTtlMs, 100);
    return value;
  }

  private pageUrlFor(source: CustomSource, params: ScrapeCatalogParams): { url: string; paged: boolean } {
    const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
    const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
    const search = (params.search ?? "").trim().slice(0, 100);
    const paged = source.url.includes("{page}");
    const page = paged ? Math.floor(skip / rows) + 1 : 1;
    const url = source.url.replace(/\{search\}/g, encodeURIComponent(search)).replace(/\{page\}/g, String(page));
    validateHttpUrl(url, '"url"');
    return { url, paged };
  }

  async catalog(sourceId: string, params: ScrapeCatalogParams = {}): Promise<CatalogResponse> {
    const source = this.get(sourceId);
    if (!source) throw new CustomSourceError(`there is no source with id "${sourceId}"`, "not_found");
    return this.scrapeCatalog(source, params);
  }

  private async scrapeCatalog(source: CustomSource, params: ScrapeCatalogParams = {}): Promise<CatalogResponse> {
    const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
    const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
    const search = (params.search ?? "").trim().slice(0, 100);
    const { url, paged } = this.pageUrlFor(source, { ...params, search, skip, rows });
    const page = await this.fetchPage(url);
    const root = parsePage(page.html);
    // When {search} is in the URL the site does the filtering; otherwise
    // filter the scraped items here.
    const tokensSearch = source.url.includes("{search}") ? "" : search;

    if (!source.itemSelector) {
      const title =
        (source.titleSelector ? firstText(root, [source.titleSelector]) : "") ||
        metaContent(root, ["og:title", "twitter:title"]) ||
        firstText(root, ["h1", "title"]) ||
        source.name;
      const name = cleanText(title, 160) || source.name;
      const description = cleanText(
        (source.descriptionSelector ? firstText(root, [source.descriptionSelector]) : "") ||
          metaContent(root, ["og:description", "description"]),
        360,
      );
      const poster = posterFor(root, source, page.url) ?? resolveHttpUrl(metaContent(root, ["og:image", "twitter:image"]), page.url);
      const yearText = source.yearSelector ? firstText(root, [source.yearSelector]) : "";
      const year = parseYear(yearText) ?? parseYear(`${title} ${description}`);
      if (tokensSearch && !matchSearch(name, description, year ? String(year) : undefined, tokensSearch)) {
        return { metas: [], cacheMaxAge: 300, staleRevalidate: 1800 };
      }
      if (skip > 0) return { metas: [], cacheMaxAge: 300, staleRevalidate: 1800 };
      const id = customItemId(source.id, page.url);
      const meta = buildMetaPreview(source, id, { name, poster, description, year });
      return { metas: [meta], cacheMaxAge: 300, staleRevalidate: 1800 };
    }

    const items = selectAll(root, source.itemSelector);
    const metas: MetaPreview[] = [];
    const seen = new Set<string>();
    for (const el of items.slice(0, 200)) {
      const link = elementLink(el, source, page.url);
      if (!link) continue;
      const parsedLink = pageBelongsToSource(source, link);
      if (!parsedLink) continue;
      const linkUrl = parsedLink.href;
      const id = customItemId(source.id, linkUrl);
      if (seen.has(id)) continue;
      const name = itemTitle(el, source, linkUrl);
      const description = cleanText(
        source.descriptionSelector ? selectOne(el, source.descriptionSelector)?.text ?? "" : "",
        360,
      );
      const poster = posterFor(el, source, page.url) ?? null;
      const yearText = source.yearSelector ? selectOne(el, source.yearSelector)?.text ?? "" : "";
      const year = parseYear(yearText) ?? parseYear(`${name} ${el.text ?? ""}`);
      if (tokensSearch && !matchSearch(name, description, year ? String(year) : undefined, tokensSearch)) continue;
      seen.add(id);
      metas.push(buildMetaPreview(source, id, { name, poster, description, year }));
    }

    const pageMetas = paged ? metas.slice(0, rows) : metas.slice(skip, skip + rows);
    return { metas: pageMetas, cacheMaxAge: 300, staleRevalidate: 1800 };
  }

  private resolvePage(source: CustomSource, pageUrl: string): URL {
    const parsed = pageBelongsToSource(source, pageUrl);
    if (!parsed) throw new CustomSourceError("the item address is not on this source's page", "invalid");
    return parsed;
  }

  async meta(sourceId: string, pageUrl: string): Promise<{ meta: MetaDetail; cacheMaxAge: number }> {
    const source = this.get(sourceId);
    if (!source) throw new CustomSourceError(`there is no source with id "${sourceId}"`, "not_found");
    return this.scrapeMeta(source, pageUrl);
  }

  private async scrapeMeta(source: CustomSource, pageUrl: string): Promise<{ meta: MetaDetail; cacheMaxAge: number }> {
    this.resolvePage(source, pageUrl);
    const page = await this.fetchPage(pageUrl);
    const resolved = this.resolvePage(source, page.url);
    const root = parsePage(page.html);
    const title =
      (source.titleSelector ? firstText(root, [source.titleSelector]) : "") ||
      metaContent(root, ["og:title", "twitter:title"]) ||
      firstText(root, ["h1", "title"]) ||
      source.name;
    const name = cleanText(title, 160) || source.name;
    const description =
      cleanText(
        (source.descriptionSelector ? firstText(root, [source.descriptionSelector]) : "") ||
          metaContent(root, ["og:description", "description"]),
        1800,
      ) || `A film from ${source.name}.`;
    const poster =
      posterFor(root, source, resolved.href) ??
      resolveHttpUrl(metaContent(root, ["og:image", "twitter:image"]), resolved.href) ??
      "";
    const yearText = source.yearSelector ? firstText(root, [source.yearSelector]) : "";
    const year = parseYear(yearText) ?? parseYear(metaContent(root, ["og:title", "og:description"])) ?? parseYear(name);
    const id = customItemId(source.id, pageUrl);
    const meta: MetaDetail = {
      id,
      type: "movie",
      name,
      poster,
      background: poster,
      description,
      releaseInfo: year ? String(year) : undefined,
      externalUrl: resolved.href,
      "x-kinora": {
        sourceName: source.name,
        pageUrl: resolved.href,
      },
    };
    return { meta, cacheMaxAge: 300 };
  }

  async metaForItem(itemId: string): Promise<{ meta: MetaDetail; cacheMaxAge: number }> {
    const parsed = parseCustomItemId(itemId);
    if (!parsed) throw new CustomSourceError("unknown custom item id", "invalid");
    return this.meta(parsed.sourceId, parsed.pageUrl);
  }

  async streams(sourceId: string, pageUrl: string): Promise<StreamsResponse> {
    const source = this.get(sourceId);
    if (!source) throw new CustomSourceError(`there is no source with id "${sourceId}"`, "not_found");
    return this.scrapeStreams(source, pageUrl);
  }

  private async scrapeStreams(source: CustomSource, pageUrl: string): Promise<StreamsResponse> {
    this.resolvePage(source, pageUrl);
    const page = await this.fetchPage(pageUrl);
    const resolved = this.resolvePage(source, page.url);
    const root = parsePage(page.html);
    const candidates = collectStreamCandidates(root, page.html, source, resolved.href);
    return buildCustomStreams(source, candidates);
  }

  async streamsForItem(itemId: string): Promise<StreamsResponse> {
    const parsed = parseCustomItemId(itemId);
    if (!parsed) throw new CustomSourceError("unknown custom item id", "invalid");
    return this.streams(parsed.sourceId, parsed.pageUrl);
  }

  async preview(input: unknown): Promise<SourcePreview> {
    const source = normalizeSource(input);
    const catalog = await this.scrapeCatalog(source, { rows: 5 });
    const items = catalog.metas.slice(0, 5);
    let streams: StreamObject[] = [];
    let streamError: string | undefined;
    const first = items[0];
    if (first) {
      const parsed = parseCustomItemId(first.id);
      if (parsed) {
        try {
          streams = (await this.scrapeStreams(source, parsed.pageUrl)).streams.slice(0, 5);
        } catch (e) {
          streamError = errorMessage(e);
        }
      }
    }
    return { source, items, streams, ...(streamError ? { streamError } : {}) };
  }
}
