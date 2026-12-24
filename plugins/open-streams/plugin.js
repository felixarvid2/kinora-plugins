"use strict";
var KinoraOpenStreamsPlugin = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // kinora/entry.ts
  var entry_exports = {};
  __export(entry_exports, {
    create: () => create
  });

  // src/curated.ts
  var CURATED_FILMS = [
    { identifier: "youtube-aqz-KE-bpKQ", year: 2014 },
    // Big Buck Bunny, 4K
    { identifier: "BigBuckBunnyFULLHD60FPS", year: 2008 },
    { identifier: "Sintel", year: 2010 },
    { identifier: "Tears-of-Steel", year: 2012 },
    { identifier: "ElephantsDream", year: 2006 },
    { identifier: "CosmosLaundromatFirstCycle", year: 2015 },
    { identifier: "Caminandes1LlamaDrama", year: 2013 },
    { identifier: "Caminandes2GranDillama", year: 2013 },
    { identifier: "CaminandesLlamigos", year: 2016 },
    { identifier: "agent327operationbarbershop", year: 2017 },
    { identifier: "spring_blenderopenmovie", year: 2019 },
    { identifier: "coffee-run", year: 2020 },
    { identifier: "sprite-fright", year: 2021 },
    { identifier: "charge_202601", year: 2022 },
    { identifier: "wing-it", year: 2023 },
    { identifier: "Glass_201703", year: 2015 }
  ];
  var CURATED_SERIES = [
    { identifier: "pioneer-one", name: "Pioneer One", year: 2010 },
    { identifier: "tateseason1", name: "Tate", year: 1960 },
    { identifier: "Bonanza_pd", name: "Bonanza", year: 1959 },
    { identifier: "SherlockHolmes1954", name: "The Adventures of Sherlock Holmes", year: 1954 },
    { identifier: "theloneranger_201705", name: "The Lone Ranger", year: 1949 }
  ];
  var FILM_IDS = new Map(CURATED_FILMS.map((f) => [f.identifier, f]));
  var SERIES_IDS = new Map(CURATED_SERIES.map((s) => [s.identifier, s]));
  function curatedFilm(identifier) {
    return FILM_IDS.get(identifier);
  }
  function curatedSeries(identifier) {
    return SERIES_IDS.get(identifier);
  }
  function isCuratedIdentifier(identifier) {
    return FILM_IDS.has(identifier) || SERIES_IDS.has(identifier);
  }
  function curatedIdentifierClause() {
    return `identifier:(${CURATED_FILMS.map((f) => `"${f.identifier}"`).join(" OR ")})`;
  }

  // src/archive.ts
  var ARCHIVE_BASE = "https://archive.org";
  var ADDON_VERSION = "0.2.3";
  var USER_AGENT = `KinoraOpenStreams/${ADDON_VERSION} (+https://github.com/felixarvid2/Kinora)`;
  var OPEN_COLLECTIONS = ["feature_films", "prelinger", "animationandcartoons"];
  var OPEN_FORMATS = ["mp4", "m4v", "webm", "mkv", "mov", "ogv", "avi", "mpg", "mpeg", "ts"];
  var OPEN_FILM_QUERY = `((collection:feature_films OR collection:prelinger OR collection:animationandcartoons) OR ${curatedIdentifierClause()}) AND mediatype:movies AND format:"Archive BitTorrent" AND (licenseurl:*creativecommons* OR licenseurl:*publicdomain*)`;
  var BASE_QUERY = OPEN_FILM_QUERY;
  var SEARCH_FIELDS = [
    "identifier",
    "title",
    "year",
    "description",
    "creator",
    "downloads",
    "licenseurl",
    "collection"
  ];
  var ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
  var MAX_JSON_BYTES = 4 * 1024 * 1024;
  var MAX_TORRENT_BYTES = 8 * 1024 * 1024;
  var SEARCH_TTL_MS = 10 * 60 * 1e3;
  var METADATA_TTL_MS = 30 * 60 * 1e3;
  var ArchiveError = class extends Error {
    constructor(message, code) {
      super(message);
      this.code = code;
      this.name = "ArchiveError";
    }
    code;
  };
  function isValidArchiveId(id) {
    return ID_PATTERN.test(id);
  }
  function identifierFromItemId(itemId) {
    if (!itemId.startsWith("ia:")) return null;
    const id = itemId.slice(3);
    return isValidArchiveId(id) ? id : null;
  }
  function itemIdForIdentifier(identifier) {
    return `ia:${identifier}`;
  }
  function searchTokens(text) {
    const tokens = text.normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];
    return tokens.map((t) => t.slice(0, 32)).filter(Boolean).slice(0, 8);
  }
  function searchClause(text) {
    const tokens = searchTokens(text);
    if (tokens.length === 0) return null;
    const terms = tokens.map((t) => `${t}*`).join(" AND ");
    return `(title:(${terms}) OR description:(${terms}))`;
  }
  function textValue(value) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join("; ");
    return "";
  }
  function firstValue(value) {
    if (Array.isArray(value)) return textValue(value[0]);
    return textValue(value);
  }
  function isOpenItem(meta) {
    const license = textValue(meta.metadata.licenseurl).toLowerCase();
    const hasOpenLicense = license.includes("creativecommons.org") || license.includes("publicdomain");
    if (!hasOpenLicense) return false;
    const mediaType = textValue(meta.metadata.mediatype).toLowerCase();
    if (mediaType && mediaType !== "movies" && mediaType !== "movie") return false;
    const identifier = firstValue(meta.metadata.identifier);
    if (isCuratedIdentifier(identifier)) return true;
    const collections = collectionNames(meta.metadata.collection);
    return collections.some((c) => OPEN_COLLECTIONS.includes(c));
  }
  function isCuratedSeriesItem(identifier, meta) {
    return !!curatedSeries(identifier) && openLicenseAndFilm(meta);
  }
  function isCuratedFilmItem(identifier, meta) {
    return !!curatedFilm(identifier) && openLicenseAndFilm(meta);
  }
  function openLicenseAndFilm(meta) {
    const license = textValue(meta.metadata.licenseurl).toLowerCase();
    if (!license.includes("creativecommons.org") && !license.includes("publicdomain")) return false;
    const mediaType = textValue(meta.metadata.mediatype).toLowerCase();
    return !mediaType || mediaType === "movies" || mediaType === "movie";
  }
  function collectionNames(value) {
    if (Array.isArray(value)) return value.flatMap((v) => textValue(v).split(/[;,]/)).map((s) => s.trim()).filter(Boolean);
    return textValue(value).split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  }
  function isVideoFile(name) {
    const lower = name.toLowerCase();
    if (lower.includes("__ia_thumb") || lower.includes(".____padding_file") || lower.startsWith(".")) return false;
    return OPEN_FORMATS.some((ext) => lower.endsWith(`.${ext}`));
  }
  function extensionOf(name) {
    const lower = name.toLowerCase();
    const dot = lower.lastIndexOf(".");
    return dot >= 0 ? lower.slice(dot + 1) : "";
  }
  function filenameOf(path) {
    const normalized = path.replace(/\\/g, "/");
    return normalized.slice(normalized.lastIndexOf("/") + 1);
  }
  function encodeArchivePath(name) {
    return name.split("/").map(encodeURIComponent).join("/");
  }
  function archiveDownloadUrl(identifier, fileName, baseUrl = ARCHIVE_BASE) {
    return `${baseUrl}/download/${encodeURIComponent(identifier)}/${encodeArchivePath(fileName)}`;
  }
  function archivePosterUrl(identifier, baseUrl = ARCHIVE_BASE) {
    return `${baseUrl}/services/img/${encodeURIComponent(identifier)}`;
  }
  var ArchiveClient = class {
    baseUrl;
    fetchImpl;
    timeoutMs;
    searchCache = /* @__PURE__ */ new Map();
    metadataCache = /* @__PURE__ */ new Map();
    torrentCache = /* @__PURE__ */ new Map();
    constructor(options = {}) {
      this.baseUrl = (options.baseUrl ?? ARCHIVE_BASE).replace(/\/+$/, "");
      this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
      this.timeoutMs = options.timeoutMs ?? 15e3;
    }
    async getBytes(url, maxBytes, timeoutMs = this.timeoutMs) {
      let response;
      try {
        response = await this.fetchImpl(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
          redirect: "follow",
          signal: AbortSignal.timeout(timeoutMs)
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
    async getJson(url) {
      const bytes = await this.getBytes(url, MAX_JSON_BYTES);
      try {
        return JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        throw new ArchiveError("the Internet Archive sent something that is not JSON", "upstream");
      }
    }
    /** Search the open film collections, 24 items at a time. */
    async search(params = {}) {
      const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
      const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
      const text = (params.text ?? "").trim().slice(0, 100);
      let clause = null;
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
      const raw = await this.getJson(url.toString());
      const numFound = Number(raw.response?.numFound ?? 0);
      const docs = Array.isArray(raw.response?.docs) ? raw.response.docs : [];
      const value = {
        numFound: Number.isFinite(numFound) ? numFound : 0,
        docs: docs.filter((d) => typeof d?.identifier === "string" && isValidArchiveId(d.identifier))
      };
      remember(this.searchCache, cacheKey, value, SEARCH_TTL_MS, 100);
      return value;
    }
    /** Download counts for a set of identifiers, used to sort the curated catalogs. */
    async stats(identifiers) {
      const ids = [...new Set(identifiers.filter(isValidArchiveId))].slice(0, 50);
      const out = /* @__PURE__ */ new Map();
      if (ids.length === 0) return out;
      const url = new URL("/advancedsearch.php", this.baseUrl);
      url.searchParams.set("q", `identifier:(${ids.map((id) => `"${id}"`).join(" OR ")})`);
      url.searchParams.append("fl[]", "identifier");
      url.searchParams.append("fl[]", "downloads");
      url.searchParams.set("rows", String(ids.length));
      url.searchParams.set("output", "json");
      const raw = await this.getJson(url.toString());
      const docs = Array.isArray(raw.response?.docs) ? raw.response.docs : [];
      for (const doc of docs) {
        if (typeof doc.identifier !== "string") continue;
        const downloads = Number(doc.downloads ?? 0);
        out.set(doc.identifier, Number.isFinite(downloads) ? downloads : 0);
      }
      return out;
    }
    /** Full metadata and file list for one item. */
    async metadata(identifier) {
      if (!isValidArchiveId(identifier)) throw new ArchiveError("bad Archive identifier", "invalid");
      const cached = this.metadataCache.get(identifier);
      if (cached && cached.expires > Date.now()) return cached.value;
      const url = `${this.baseUrl}/metadata/${encodeURIComponent(identifier)}`;
      const raw = await this.getJson(url);
      if (!raw || typeof raw !== "object" || !raw.metadata || typeof raw.metadata !== "object") {
        throw new ArchiveError("the Internet Archive returned no metadata for this item", "not_found");
      }
      const value = {
        metadata: raw.metadata,
        files: Array.isArray(raw.files) ? raw.files.filter((f) => typeof f?.name === "string") : [],
        server: typeof raw.server === "string" ? raw.server : void 0,
        dir: typeof raw.dir === "string" ? raw.dir : void 0
      };
      if (value.files.length === 0) throw new ArchiveError("this Archive item has no files", "not_found");
      remember(this.metadataCache, identifier, value, METADATA_TTL_MS, 200);
      return value;
    }
    /** The item's Archive BitTorrent, checked against the open-content filter. */
    async torrent(identifier) {
      const metadata = await this.metadata(identifier);
      if (!isOpenItem(metadata)) {
        throw new ArchiveError("this item is not in an open collection with an open licence", "invalid");
      }
      const torrentFile = metadata.files.find((f) => (f.format ?? "").toLowerCase() === "archive bittorrent") ?? metadata.files.find((f) => f.name.toLowerCase().endsWith("_archive.torrent"));
      if (!torrentFile) throw new ArchiveError("this item has no Archive BitTorrent", "not_found");
      const cacheKey = identifier;
      const cached = this.torrentCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) return { bytes: cached.value, metadata };
      const bytes = await this.getBytes(archiveDownloadUrl(identifier, torrentFile.name, this.baseUrl), MAX_TORRENT_BYTES, 3e4);
      remember(this.torrentCache, cacheKey, bytes, METADATA_TTL_MS, 60);
      return { bytes, metadata };
    }
    /** The Archive item's licence URL, title, year and collections as plain text. */
    static details(meta) {
      return {
        title: firstValue(meta.metadata.title).trim(),
        year: parseYear(firstValue(meta.metadata.year) || firstValue(meta.metadata.date)),
        description: textValue(meta.metadata.description),
        creator: textValue(meta.metadata.creator),
        licenseUrl: firstValue(meta.metadata.licenseurl),
        collections: collectionNames(meta.metadata.collection)
      };
    }
  };
  function parseYear(value) {
    const text = Array.isArray(value) ? value.join(" ") : String(value ?? "");
    const match = text.match(/\b(1[89]\d{2}|20\d{2}|21\d{2})\b/);
    if (!match) return void 0;
    const year = Number(match[1]);
    return year >= 1800 && year <= 2199 ? year : void 0;
  }
  function remember(cache, key, value, ttlMs, maxEntries) {
    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest !== void 0) cache.delete(oldest);
    }
    cache.set(key, { value, expires: Date.now() + ttlMs });
  }
  function errorMessage(e) {
    return e instanceof Error ? e.message : String(e);
  }

  // src/cinemeta.ts
  async function request(fetchImpl, path) {
    const response = await fetchImpl("https://v3-cinemeta.strem.io/" + path + ".json");
    if (!response.ok) throw new Error(`Cinemeta HTTP ${response.status}`);
    return await response.json();
  }
  function preview(type, item) {
    if (!item?.id || !/^tt\d{5,10}$/.test(item.id) || !item.name || item.type !== type) return;
    const { id, name, poster, background, description, releaseInfo } = item;
    return { id, name, type, poster: poster ?? "", background, description, releaseInfo, posterShape: "poster" };
  }
  async function cinemaCatalog(fetchImpl, type, search, skip, rows, genre = "", newest = false) {
    const query = search.trim();
    const source = newest && !query ? "year" : "top";
    const suffix = query ? "/search=" + encodeURIComponent(query) : genre && !newest ? "/genre=" + encodeURIComponent(genre) : "";
    const paths = [`catalog/${type}/${source}${suffix}`];
    if (newest && genre && !query) paths.push(`catalog/${type}/top/genre=${encodeURIComponent(genre)}`);
    const pages = await Promise.allSettled(paths.map((path) => request(fetchImpl, path)));
    if (pages.every((page) => page.status === "rejected")) throw new Error("Cinemeta catalog unavailable");
    const metas = pages.flatMap((page) => page.status === "fulfilled" ? page.value.metas ?? [] : []);
    const now = Date.now();
    const candidates = metas.filter((item) => (!genre || item?.genres?.includes(genre)) && (!newest || !item?.released || Date.parse(item.released) <= now));
    if (newest) {
      const date = (item) => Date.parse(item.released ?? "") || 0;
      candidates.sort((a, b) => date(b) - date(a));
    }
    const unique = new Map(candidates.map((item) => [item?.id, item]));
    const titles = [...unique.values()].map((item) => preview(type, item)).filter((item) => item !== void 0);
    return { metas: titles.slice(skip, skip + rows), cacheMaxAge: 600 };
  }
  async function cinemaMeta(fetchImpl, type, id) {
    if (!/^tt\d{5,10}$/.test(id)) throw new Error("Invalid IMDb ID");
    const { meta } = await request(fetchImpl, `meta/${type}/${id}`);
    const item = meta && preview(type, meta);
    if (!item || item.id !== id) throw new Error("Unknown Cinemeta title");
    return { meta: {
      ...item,
      externalUrl: `https://www.imdb.com/title/${id}/`,
      videos: type === "series" ? (meta?.videos ?? []).flatMap((v) => {
        const parts = v?.id?.split(":");
        const season = Number(v?.season ?? parts?.[1]);
        const episode = Number(v?.episode ?? v?.number ?? parts?.[2]);
        if (!Number.isInteger(season) || season < 0 || !Number.isInteger(episode) || episode < 0) return [];
        const title = v.title?.trim() || v.name?.trim() || `S${season}E${episode}`;
        return [{ id: `${id}:${season}:${episode}`, season, episode, title, overview: v.overview }];
      }) : void 0
    } };
  }
  async function combinedCatalog(fetchImpl, type, search, skip, rows, archivePage, genre = "", newest = false) {
    if (genre) return cinemaCatalog(fetchImpl, type, search, skip, rows, genre, newest);
    const cinema = await cinemaCatalog(fetchImpl, type, search, 0, skip + rows, "", newest).catch(() => ({ metas: [] }));
    const metas = cinema.metas.slice(skip);
    if (metas.length === rows) return { metas };
    const offset = Math.max(0, skip - cinema.metas.length);
    const start = offset - offset % rows;
    try {
      const page = await archivePage(start);
      metas.push(...page.metas.slice(offset - start, offset - start + rows - metas.length));
      if (metas.length < rows && page.metas.length === rows) {
        const next = await archivePage(start + rows);
        metas.push(...next.metas.slice(0, rows - metas.length));
      }
    } catch (error) {
      if (!metas.length) throw error;
    }
    return { metas };
  }
  async function cinemaStreamQuery(fetchImpl, type, id) {
    const match = /^(tt\d{5,10})(?::(\d{1,4}):(\d{1,5}))?$/.exec(id);
    if (!match || type === "series" !== (match[2] !== void 0)) return;
    const { meta } = await cinemaMeta(fetchImpl, type, match[1]);
    const title = meta.name;
    const year = parseYear(meta.releaseInfo);
    if (type === "movie") return { type, title, year };
    return { type, title, year, season: Number(match[2]), episode: Number(match[3]) };
  }

  // src/protocol.ts
  var ADDON_ID = "org.kinora.open-streams";
  var CATALOG_MOVIES_POPULAR = "movies-popular";
  var CATALOG_MOVIES_NEWEST = "movies-newest";
  var CATALOG_SERIES_POPULAR = "series-popular";
  var CATALOG_SERIES_NEWEST = "series-newest";
  function manifest(customSources = [], options = {}) {
    const prefixes = customSources.length > 0 ? ["ia:", "cs:"] : ["ia:"];
    const subtitlesEnabled = options.subtitles !== false;
    const genres = "Action Adventure Animation Biography Comedy Crime Documentary Drama Family Fantasy History Horror Mystery Romance Sci-Fi Sport Thriller War Western".split(" ");
    const filters2 = [{ name: "search", isRequired: false }, { name: "genre", options: genres }];
    const catalogs = [
      { type: "movie", id: "cinema-movies", name: "Popular Movies \xB7 Cinemeta", extra: [{ name: "search" }, { name: "skip" }] },
      { type: "series", id: "cinema-series", name: "Popular Series \xB7 Cinemeta", extra: [{ name: "search" }, { name: "skip" }] },
      { type: "movie", id: CATALOG_MOVIES_POPULAR, name: "Popular Movies", extra: filters2 },
      { type: "movie", id: CATALOG_MOVIES_NEWEST, name: "Newest Movies", extra: filters2 },
      { type: "series", id: CATALOG_SERIES_POPULAR, name: "Popular Series", extra: filters2 },
      { type: "series", id: CATALOG_SERIES_NEWEST, name: "Newest Series", extra: filters2 }
    ];
    for (const source of customSources) {
      catalogs.push({
        type: "movie",
        id: `custom-${source.id}`,
        name: cleanText(source.name, 64) || source.name,
        extra: [{ name: "search", isRequired: false }]
      });
    }
    return {
      id: ADDON_ID,
      version: ADDON_VERSION,
      name: "Open Streams",
      description: "Popular movies and series from Cinemeta. Public-domain and openly licensed films and series from the Internet Archive, plus torrents from the sites Torrentio scrapes, other public indexers and pages the user adds to scrape. Streams are looked up live and played peer-to-peer, with a direct HTTPS source from the Archive as a fallback, and subtitles come from OpenSubtitles through Stremio's subtitle resource.",
      resources: [
        "catalog",
        { name: "meta", types: ["movie", "series"], idPrefixes: [...prefixes, "tt"] },
        { name: "stream", types: ["movie", "series"], idPrefixes: [...prefixes, "tt"] },
        ...subtitlesEnabled ? [{ name: "subtitles", types: ["movie", "series"], idPrefixes: prefixes }] : []
      ],
      types: ["movie", "series"],
      catalogs,
      idPrefixes: [...prefixes, "tt"]
    };
  }
  function cleanText(value, maxLength) {
    const raw = Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "";
    return raw.replace(/<br\s*\/?>/gi, " ").replace(/<\/?[a-z][^>]*>/gi, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
  }
  function titleOf(identifier, title) {
    return cleanText(title, 160) || cleanText(identifier.replace(/[_-]+/g, " "), 160) || "Untitled";
  }
  function previewFromMetadata(identifier, meta, options = {}) {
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
      description: cleanText(d.description, 360) || void 0,
      releaseInfo: year ? String(year) : void 0,
      posterShape: "poster",
      ...type === "movie" ? { behaviorHints: { defaultVideoId: id } } : {}
    };
  }
  function metaResponse(identifier, meta, options = {}) {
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
    const metaOut = {
      id,
      type,
      name: cleanText(options.name, 160) || titleOf(identifier, d.title),
      poster,
      background: poster,
      description: cleanText(d.description, 1800) || "A public-domain or openly licensed film from the Internet Archive.",
      releaseInfo: year ? String(year) : void 0,
      credits: cleanText(d.creator, 200) || void 0,
      externalUrl: archiveUrl,
      "x-kinora": {
        licenseUrl: cleanText(d.licenseUrl, 300),
        collections: d.collections.slice(0, 8),
        archiveUrl
      }
    };
    if (options.episodes) {
      metaOut.videos = options.episodes.map((ep) => ({
        id: `${id}:${ep.season}:${ep.episode}`,
        title: ep.title,
        season: ep.season,
        episode: ep.episode,
        overview: `S${String(ep.season).padStart(2, "0")}E${String(ep.episode).padStart(2, "0")} \xB7 ${ep.quality}`
      }));
    }
    return { meta: metaOut, cacheMaxAge: 1800 };
  }
  function qualityLabel(file, fileName) {
    const height = Number(file?.height ?? 0);
    const width = Number(file?.width ?? 0);
    let effective = Number.isFinite(height) && height > 0 ? height : Number.isFinite(width) && width > 0 ? width * 9 / 16 : 0;
    const fromName = fileName.match(/(?:^|[^0-9])(2160|1080|720|576|480|360|240)p(?![0-9])/i);
    if (fromName) effective = Math.max(effective, Number(fromName[1]));
    if (effective >= 1800) return "4K";
    if (effective >= 1e3) return "1080p";
    if (effective >= 700) return "720p";
    if (effective >= 540) return "576p";
    if (effective >= 440) return "480p";
    if (effective >= 330) return "360p";
    if (effective >= 220) return "240p";
    return "Video";
  }
  function formatScore(file) {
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
  function containerScore(name) {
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
  var QUALITY_SCORE = {
    "4K": 5e3,
    "1080p": 4e3,
    "720p": 3e3,
    "576p": 2500,
    "480p": 2e3,
    "360p": 1500,
    "240p": 1e3,
    Video: 500
  };
  function fileScore(file, fileName, size) {
    return (QUALITY_SCORE[qualityLabel(file, fileName)] ?? 500) + formatScore(file) + containerScore(fileName) + Math.min(size / 1e12, 0.5);
  }
  function formatSize(bytes) {
    if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "size unknown";
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
    return `${Math.round(bytes / 1024)} KB`;
  }

  // src/catalog.ts
  function matches(entry, tokens) {
    if (tokens.length === 0) return true;
    return tokens.every((token) => entry.searchText.includes(token));
  }
  function sortEntries(entries, sort) {
    return entries.sort((a, b) => {
      if (sort === "newest") return b.year - a.year || b.downloads - a.downloads || a.preview.name.localeCompare(b.preview.name);
      return b.downloads - a.downloads || b.year - a.year || a.preview.name.localeCompare(b.preview.name);
    });
  }
  function paged(entries, skip, rows) {
    return {
      metas: entries.slice(skip, skip + rows).map((e) => e.preview),
      cacheMaxAge: 600,
      staleRevalidate: 3600
    };
  }
  function archiveYear(meta) {
    const d = ArchiveClient.details(meta);
    return d.year ?? 0;
  }
  function searchText(meta, name) {
    const d = ArchiveClient.details(meta);
    return `${name} ${d.description} ${d.creator} ${d.year ?? ""}`.toLowerCase();
  }
  async function curatedMoviesCatalog(archive, params) {
    const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
    const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
    const tokens = searchTokens(params.search ?? "").map((t) => t.toLowerCase());
    const stats = await archive.stats(CURATED_FILMS.map((f) => f.identifier)).catch(() => /* @__PURE__ */ new Map());
    const settled = await Promise.allSettled(
      CURATED_FILMS.map(async (film) => {
        const meta = await archive.metadata(film.identifier);
        if (!isCuratedFilmItem(film.identifier, meta)) return null;
        const preview2 = previewFromMetadata(film.identifier, meta, { year: film.year });
        const year = archiveYear(meta) || film.year || parseYear(preview2.releaseInfo) || 0;
        const entry = {
          preview: { ...preview2, releaseInfo: year ? String(year) : void 0 },
          downloads: stats.get(film.identifier) ?? 0,
          year,
          searchText: searchText(meta, preview2.name)
        };
        return matches(entry, tokens) ? entry : null;
      })
    );
    const entries = settled.flatMap((r) => r.status === "fulfilled" && r.value ? [r.value] : []);
    return paged(sortEntries(entries, params.sort), skip, rows);
  }
  async function curatedSeriesCatalog(archive, params) {
    const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
    const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
    const tokens = searchTokens(params.search ?? "").map((t) => t.toLowerCase());
    const stats = await archive.stats(CURATED_SERIES.map((s) => s.identifier)).catch(() => /* @__PURE__ */ new Map());
    const settled = await Promise.allSettled(
      CURATED_SERIES.map(async (series) => {
        const meta = await archive.metadata(series.identifier);
        if (!isCuratedSeriesItem(series.identifier, meta)) return null;
        const preview2 = previewFromMetadata(series.identifier, meta, { type: "series", name: series.name, year: series.year });
        const entry = {
          preview: { ...preview2, releaseInfo: String(series.year) },
          downloads: stats.get(series.identifier) ?? 0,
          year: series.year,
          searchText: `${searchText(meta, series.name)} ${textValue(meta.metadata.subject)}`.toLowerCase()
        };
        return matches(entry, tokens) ? entry : null;
      })
    );
    const entries = settled.flatMap((r) => r.status === "fulfilled" && r.value ? [r.value] : []);
    return paged(sortEntries(entries, params.sort), skip, rows);
  }

  // kinora/shims/fs.ts
  function store() {
    const s = globalThis.__kinoraPluginStorage;
    if (!s) throw new Error("plugin storage is not available");
    return s;
  }
  function existsSync(path) {
    return store().getItem(String(path)) !== null;
  }
  function readFileSync(path) {
    const value = store().getItem(String(path));
    if (value === null) throw new Error(`ENOENT: ${path}`);
    return value;
  }
  function writeFileSync(path, data) {
    store().setItem(String(path), String(data));
  }
  function renameSync(from, to) {
    const value = readFileSync(from);
    writeFileSync(to, value);
    store().removeItem(String(from));
  }
  function mkdirSync(_path, _options) {
  }

  // kinora/shims/path.ts
  function dirname(path) {
    const trimmed = String(path).replace(/\/+$/, "");
    const slash = trimmed.lastIndexOf("/");
    return slash >= 0 ? trimmed.slice(0, slash) || "." : ".";
  }

  // node_modules/node-html-parser/dist/index.mjs
  var __defProp2 = Object.defineProperty;
  var __exportAll = (all, no_symbols) => {
    let target = {};
    for (var name in all) __defProp2(target, name, {
      get: all[name],
      enumerable: true
    });
    if (!no_symbols) __defProp2(target, Symbol.toStringTag, { value: "Module" });
    return target;
  };
  var decodeMap = /* @__PURE__ */ new Map([
    [0, 65533],
    [128, 8364],
    [130, 8218],
    [131, 402],
    [132, 8222],
    [133, 8230],
    [134, 8224],
    [135, 8225],
    [136, 710],
    [137, 8240],
    [138, 352],
    [139, 8249],
    [140, 338],
    [142, 381],
    [145, 8216],
    [146, 8217],
    [147, 8220],
    [148, 8221],
    [149, 8226],
    [150, 8211],
    [151, 8212],
    [152, 732],
    [153, 8482],
    [154, 353],
    [155, 8250],
    [156, 339],
    [158, 382],
    [159, 376]
  ]);
  function replaceCodePoint$1(codePoint) {
    var _decodeMap$get;
    if (codePoint >= 55296 && codePoint <= 57343 || codePoint > 1114111) return 65533;
    return (_decodeMap$get = decodeMap.get(codePoint)) !== null && _decodeMap$get !== void 0 ? _decodeMap$get : codePoint;
  }
  function decodeBase64(input) {
    const binary = atob(input);
    const evenLength = binary.length & -2;
    const out = new Uint16Array(evenLength / 2);
    for (let index = 0, outIndex = 0; index < evenLength; index += 2) {
      const lo = binary.charCodeAt(index);
      const hi = binary.charCodeAt(index + 1);
      out[outIndex++] = lo | hi << 8;
    }
    return out;
  }
  var htmlDecodeTree = /* @__PURE__ */ decodeBase64("QR08ALkAAgH6AYsDNQR2BO0EPgXZBQEGLAbdBxMISQrvCmQLfQurDKQNLw4fD4YPpA+6D/IPAAAAAAAAAAAAAAAAKhBMEY8TmxUWF2EYLBkxGuAa3RsJHDscWR8YIC8jSCSIJcMl6ie3Ku8rEC0CLjoupS7kLgAIRU1hYmNmZ2xtbm9wcnN0dVQAWgBeAGUAaQBzAHcAfgCBAIQAhwCSAJoAoACsALMAbABpAGcAO4DGAMZAUAA7gCYAJkBjAHUAdABlADuAwQDBQHIiZXZlAAJhAAFpeW0AcgByAGMAO4DCAMJAEGRyAADgNdgE3XIAYQB2AGUAO4DAAMBA8CFoYZFj4SFjcgBhZAAAoFMqAAFncIsAjgBvAG4ABGFmAADgNdg43fAlbHlGdW5jdGlvbgCgYSBpAG4AZwA7gMUAxUAAAWNzpACoAHIAAOA12Jzc6SFnbgCgVCJpAGwAZABlADuAwwDDQG0AbAA7gMQAxEAABGFjZWZvcnN1xQDYANoA7QDxAPYA+QD8AAABY3LJAM8AayNzbGFzaAAAoBYidgHTANUAAKDnKmUAZAAAoAYjeQARZIABY3J0AOAA5QDrAGEidXNlAACgNSLuI291bGxpcwCgLCFhAJJjcgAA4DXYBd1wAGYAAOA12Dnd5SF2ZdhiYwDyAOoAbSJwZXEAAKBOIgAHSE9hY2RlZmhpbG9yc3UXARoBHwE6AVIBVQFiAWQBZgGCAakB6QHtAfIBYwB5ACdkUABZADuAqQCpQIABY3B5ACUBKAE1AfUhdGUGYWmg0iJ0KGFsRGlmZmVyZW50aWFsRAAAoEUhbCJleXMAAKAtIQACYWVpb0EBRAFKAU0B8iFvbgxhZABpAGwAO4DHAMdAcgBjAAhhbiJpbnQAAKAwIm8AdAAKYQABZG5ZAV0BaSJsbGEAuGB0I2VyRG90ALdg8gA5AWkAp2NyImNsZQAAAkRNUFRwAXQBeQF9AW8AdAAAoJkiaSJudXMAAKCWIuwhdXMAoJUiaSJtZXMAAKCXIm8AAAFjc4cBlAFrKndpc2VDb250b3VySW50ZWdyYWwAAKAyImUjQ3VybHkAAAFEUZwBpAFvJXVibGVRdW90ZQAAoB0gdSJvdGUAAKAZIAACbG5wdbABtgHNAdgBbwBuAGWgNyIAoHQqgAFnaXQAvAHBAcUB8iJ1ZW50AKBhIm4AdAAAoC8i7yV1ckludGVncmFsAKAuIgABZnLRAdMBAKACIe8iZHVjdACgECJuLnRlckNsb2Nrd2lzZUNvbnRvdXJJbnRlZ3JhbAAAoDMi7yFzcwCgLypjAHIAAOA12J7ccABDoNMiYQBwAACgTSKABURKU1phY2VmaW9zAAsCEgIVAhgCGwIsAjQCOQI9AnMCfwNvoEUh9CJyYWhkAKARKWMAeQACZGMAeQAFZGMAeQAPZIABZ3JzACECJQIoAuchZXIAoCEgcgAAoKEhaAB2AACg5CoAAWF5MAIzAvIhb24OYRRkbAB0oAciYQCUY3IAAOA12AfdAAFhZkECawIAAWNtRQJnAvIjaXRpY2FsAAJBREdUUAJUAl8CYwJjInV0ZQC0YG8AdAFZAloC2WJiJGxlQWN1dGUA3WJyImF2ZQBgYGkibGRlANxi7yFuZACgxCJmJWVyZW50aWFsRAAAoEYhcAR9AgAAAAAAAIECjgIAABoDZgAA4DXYO91EoagAhQKJAm8AdAAAoNwgcSJ1YWwAAKBQIuIhbGUAA0NETFJVVpkCqAK1Au8C/wIRA28AbgB0AG8AdQByAEkAbgB0AGUAZwByAGEA7ADEAW8AdAKvAgAAAACwAqhgbiNBcnJvdwAAoNMhAAFlb7kC0AJmAHQAgAFBUlQAwQLGAs0CciJyb3cAAKDQIekkZ2h0QXJyb3cAoNQhZQDlACsCbgBnAAABTFLWAugC5SFmdAABQVLcAuECciJyb3cAAKD4J+kkZ2h0QXJyb3cAoPon6SRnaHRBcnJvdwCg+SdpImdodAAAAUFU9gL7AnIicm93AACg0iFlAGUAAKCoInAAQQIGAwAAAAALA3Iicm93AACg0SFvJHduQXJyb3cAAKDVIWUlcnRpY2FsQmFyAACgJSJuAAADQUJMUlRhJAM2AzoDWgNxA3oDciJyb3cAAKGTIUJVLAMwA2EAcgAAoBMpcCNBcnJvdwAAoPUhciJldmUAEWPlIWZ00gJDAwAASwMAAFIDaSVnaHRWZWN0b3IAAKBQKWUkZVZlY3RvcgAAoF4p5SJjdG9yQqC9IWEAcgAAoFYpaSJnaHQA1AFiAwAAaQNlJGVWZWN0b3IAAKBfKeUiY3RvckKgwSFhAHIAAKBXKWUAZQBBoKQiciJyb3cAAKCnIXIAcgBvAPcAtAIAAWN0gwOHA3IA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YwAAoN8i4SFycnCgtiEAoD0pgKIqImJjZG9zACsVMBU6FT4VQRVyImNhcAAAoEgqAAFhdTQVNxVwAACgRipwAACgSipvAHQAAKCNInIAAKBFKgDgKiIA/gACYWxydksVURVuFXMVcgByAG2gtyEAoDwpeQCAAWV2dwBYFWUVaRVxAHACXxUAAAAAYxVyAGUA4wAXFXUA4wAZFWUAZQAAoM4iZSJkZ2UAAKDPImUAbgA7gKQApEBlI2Fycm93AAABbHJ7FX8V5SFmdACgtiFpImdodAAAoLchZQDkAG0VAAFjaYsVkRVvAG4AaQBuAPQAkwFuAHQAAKAxImwiY3R5AACgLSOACUFIYWJjZGVmaGlqbG9yc3R1d3oAuBW7Fb8V1RXgFegV+RUKFhUWHxZUFlcWZRbFFtsW7xb7FgUXChdyAPIAtAJhAHIAAKBlKQACZ2xyc8YVyhXOFdAV5yFlcgCgICDlIXRoAKA4IfIA9QxoAHagECAAoKMiawHZFd4VYSJyb3cAAKAPKWEA4wBfAgABYXnkFecV8iFvbg9hNGQAoUYhYW/tFfQVAAFnciEC8RVyAACgyiF0InNlcQAAoHcqgAFnbG0A/xUCFgUWO4CwALBAdABhALRjcCJ0eXYAAKCxKQABaXIOFhIW8yFodACgfykA4DXYId1hAHIAAAFschsWHRYAoMMhAKDCIYACYWVnc3YAKBauAjYWOhY+Fm0AAKHEIm9zLhY0Fm4AZABzoMQi9SFpdACgZiZhIm1tYQDdY2kAbgAAoPIiAKH3AGlvQxZRFmQAZQAAgfcAO29KFksW90BuI3RpbWVzAACgxyJuAPgAUBZjAHkAUmRjAG8CXhYAAAAAYhZyAG4AAKAeI28AcAAAoA0jgAJscHR1dwBuFnEWdRaSFp4W7CFhciRgZgAA4DXYVd0AotkCZW1wc30WhBaJFo0WcQBkoFAibwB0AACgUSJpIm51cwAAoDgi7CF1cwCgFCLxInVhcmUAoKEiYgBsAGUAYgBhAHIAdwBlAGQAZwDlANcAbgCAAWFkaAClFqoWtBZyAHIAbwD3APUMbwB3AG4AYQByAHIAbwB3APMA8xVhI3Jwb29uAAABbHK8FsAWZQBmAPQAHBZpAGcAaAD0AB4WYgHJFs8WawBhAHIAbwD3AJILbwLUFgAAAADYFnIAbgAAoB8jbwBwAACgDCOAAWNvdADhFukW7BYAAXJ55RboFgDgNdi53FVkbAAAoPYp8iFvaxFhAAFkcvMW9xZvAHQAAKDxImkA5qC/JVsSAAFhaP8WAhdyAPIANQNhAPIA1wvhIm5nbGUAoKYpAAFjaQ4XEBd5AF9k5yJyYXJyAKD/JwAJRGFjZGVmZ2xtbm9wcXJzdHV4MRc4F0YXWxcyBF4XaRd5F40XrBe0F78X2RcVGCEYLRg1GEAYAAFEbzUXgRZvAPQA+BUAAWNzPBdCF3UAdABlADuA6QDpQPQhZXIAoG4qAAJhaW95TRdQF1YXWhfyIW9uG2FyAGOgViI7gOoA6kDsIW9uAKBVIk1kbwB0ABdhAAFEcmIXZhdvAHQAAKBSIgDgNdgi3XKhmipuF3QXYQB2AGUAO4DoAOhAZKCWKm8AdAAAoJgqgKGZKmlscwCAF4UXhxfuInRlcnMAoOcjAKATIWSglSpvAHQAAKCXKoABYXBzAJMXlheiF2MAcgATYXQAeQBzogUinxcAAAAAoRdlAHQAAKAFInAAMaADIDMBqRerFwCgBCAAoAUgAAFnc7AXsRdLYXAAAKACIAABZ3C4F7sXbwBuABlhZgAA4DXYVt2AAWFscwDFF8sXzxdyAHOg1SJsAACg4yl1AHMAAKBxKmkAAKG1A2x21RfYF28AbgC1Y/VjAAJjc3V24BfoF/0XEBgAAWlv5BdWF3IAYwAAoFYiaQLuFwAAAADwF+0ADQThIW50AAFnbPUX+Rd0AHIAAKCWKuUhc3MAoJUqgAFhZWkAAxgGGAoYbABzAD1gcwB0AACgXyJ2AESgYSJEAACgeCrwImFyc2wAoOUpAAFEYRkYHRhvAHQAAKBTInIAcgAAoHEpgAFjZGkAJxgqGO0XcgAAoC8hbwD0AIwCAAFhaDEYMhi3YzuA8ADwQAABbXI5GD0YbAA7gOsA60BvAACgrCCAAWNpcABGGEgYSxhsACFgcwD0ACwEAAFlb08YVxhjAHQAYQB0AGkAbwDuABoEbgBlAG4AdABpAGEAbADlADME4Ql1GAAAgRgAAIMYiBgAAAAAoRilGAAAqhgAALsYvhjRGAAA1xgnGWwAbABpAG4AZwBkAG8AdABzAGUA8QBlF3kARGRtImFsZQAAoEAmgAFpbHIAjRiRGJ0Y7CFpZwCgA/tpApcYAAAAAJoYZwAAoAD7aQBnAACgBPsA4DXYI93sIWlnAKAB++whaWcA4GYAagCAAWFsdACvGLIYthh0AACgbSZpAGcAAKAC+24AcwAAoLElbwBmAJJh8AHCGAAAxhhmAADgNdhX3QABYWvJGMwYbADsAGsEdqDUIgCg2SphI3J0aW50AACgDSoAAWFv2hgiGQABY3PeGB8ZsQPnGP0YBRkSGRUZAAAdGbID7xjyGPQY9xj5GAAA+xg7gL0AvUAAoFMhO4C8ALxAAKBVIQCgWSEAoFshswEBGQAAAxkAoFQhAKBWIbQCCxkOGQAAAAAQGTuAvgC+QACgVyEAoFwhNQAAoFghtgEZGQAAGxkAoFohAKBdITgAAKBeIWwAAKBEIHcAbgAAoCIjYwByAADgNdi73IAIRWFiY2RlZmdpamxub3JzdHYARhlKGVoZXhlmGWkZkhmWGZkZnRmgGa0ZxhnLGc8Z4BkjGmygZyIAoIwqgAFjbXAAUBlTGVgZ9SF0ZfVhbQBhAOSgswM6FgCghipyImV2ZQAfYQABaXliGWUZcgBjAB1hM2RvAHQAIWGAoWUibHFzAMYEcBl6GfGhZSLOBAAAdhlsAGEAbgD0AN8EgKF+KmNkbACBGYQZjBljAACgqSpvAHQAb6CAKmyggioAoIQqZeDbIgD+cwAAoJQqcgAA4DXYJN3noGsirATtIWVsAKA3IWMAeQBTZIChdyJFYWoApxmpGasZAKCSKgCgpSoAoKQqAAJFYWVztBm2Gb0ZwhkAoGkicABwoIoq8iFveACgiipxoIgq8aCIKrUZaQBtAACg5yJwAGYAAOA12FjdYQB2AOUAYwIAAWNp0xnWGXIAAKAKIW0AAKFzImVs3BneGQCgjioAoJAqAIM+ADtjZGxxco0E6xn0GfgZ/BkBGgABY2nvGfEZAKCnKnIAAKB6Km8AdAAAoNci0CFhcgCglSl1ImVzdAAAoHwqgAJhZGVscwAKGvQZFhrVBCAa8AEPGgAAFBpwAHIAbwD4AFkZcgAAoHgpcQAAAWxxxAQbGmwAZQBzAPMASRlpAO0A5AQAAWVuJxouGnIjdG5lcXEAAOBpIgD+xQAsGgAFQWFiY2Vma29zeUAaQxpmGmoabRqDGocalhrCGtMacgDyAMwCAAJpbG1yShpOGlAaVBpyAHMA8ABxD2YAvWBpAGwA9AASBQABZHJYGlsaYwB5AEpkAKGUIWN3YBpkGmkAcgAAoEgpAKCtIWEAcgAAoA8h6SFyYyVhgAFhbHIAcxp7Gn8a8iF0c3WgZSZpAHQAAKBlJuwhaXAAoCYg4yFvbgCguSJyAADgNdgl3XMAAAFld4wakRphInJvdwAAoCUpYSJyb3cAAKAmKYACYW1vcHIAnxqjGqcauhq+GnIAcgAAoP8h9CFodACgOyJrAAABbHKsGrMaZSRmdGFycm93AACgqSHpJGdodGFycm93AKCqIWYAAOA12Fnd4iFhcgCgFSCAAWNsdADIGswa0BpyAADgNdi93GEAcwDoAGka8iFvaydhAAFicNca2xr1IWxsAKBDIOghZW4AoBAg4Qr2GgAA/RoAAAgbExsaGwAAIRs7GwAAAAA+G2IbmRuVG6sbAACyG80b0htjAHUAdABlADuA7QDtQAChYyBpeQEbBhtyAGMAO4DuAO5AOGQAAWN4CxsNG3kANWRjAGwAO4ChAKFAAAFmcssCFhsA4DXYJt1yAGEAdgBlADuA7ADsQIChSCFpbm8AJxsyGzYbAAFpbisbLxtuAHQAAKAMKnQAAKAtIuYhaW4AoNwpdABhAACgKSHsIWlnM2GAAWFvcABDG1sbXhuAAWNndABJG0sbWRtyACthgAFlbHAAcQVRG1UbaQBuAOUAyAVhAHIA9AByBWgAMWFmAACgtyJlAGQAtWEAoggiY2ZvdGkbbRt1G3kb4SFyZQCgBSFpAG4AdKAeImkAZQAAoN0pZABvAPQAWxsAoisiY2VscIEbhRuPG5QbYQBsAACguiIAAWdyiRuNG2UAcgDzACMQ4wCCG2EicmhrAACgFyryIW9kAKA8KgACY2dwdJ8boRukG6gbeQBRZG8AbgAvYWYAAOA12FrdYQC5Y3UAZQBzAHQAO4C/AL9AAAFjabUbuRtyAADgNdi+3G4AAKIIIkVkc3bCG8QbyBvQAwCg+SJvAHQAAKD1Inag9CIAoPMiaaBiIOwhZGUpYesB1hsAANkbYwB5AFZkbAA7gO8A70AAA2NmbW9zdeYb7hvyG/Ub+hsFHAABaXnqG+0bcgBjADVhOWRyAADgNdgn3eEhdGg3YnAAZgAA4DXYW93jAf8bAAADHHIAAOA12L/c8iFjeVhk6yFjeVRkAARhY2ZnaGpvcxUcGhwiHCYcKhwtHDAcNRzwIXBhdqC6A/BjAAFleR4cIRzkIWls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ZmdobG1vcHJzdHV3CiwNLBEsHSwnLDEsQCxLLFIsYix6LIQsjyzLLOgs7Sz/LAotcgDyAAkDYQByAACgYykAAWNyFSwbLHUAdABlADuA+gD6QPIACQ1yAOMBIywAACUseQBeZHYAZQBtYQABaXkrLDAscgBjADuA+wD7QENkgAFhYmgANyw6LD0scgDyANEO7CFhY3FhYQDyAOAOAAFpckQsSCzzIWh0AKB+KQDgNdgy3XIAYQB2AGUAO4D5APlAYQFWLF8scgAAAWxyWixcLACgvyEAoL4hbABrAACggCUAAWN0Zix2LG8CbCwAAAAAcyxyAG4AZaAcI3IAAKAcI28AcAAAoA8jcgBpAACg+CUAAWFsfiyBLGMAcgBrYTuAqACoQAABZ3CILIssbwBuAHNhZgAA4DXYZt0AA2FkaGxzdZksniynLLgsuyzFLHIAcgBvAPcACQ1vAHcAbgBhAHIAcgBvAPcA2A5hI3Jwb29uAAABbHKvLLMsZQBmAPQAWyxpAGcAaAD0AF0sdQDzAKYOaQAAocUDaGzBLMIs0mNvAG4AxWPwI2Fycm93cwCgyCGAAWNpdADRLOEs5CxvAtcsAAAAAN4scgBuAGWgHSNyAACgHSNvAHAAAKAOI24AZwBvYXIAaQAAoPklYwByAADgNdjK3IABZGlyAPMs9yz6LG8AdAAAoPAi7CFkZWlhaQBmoLUlAKC0JQABYW0DLQYtcgDyAMosbAA7gPwA/EDhIm5nbGUAoKcpgAdBQkRhY2RlZmxub3Byc3oAJy0qLTAtNC2bLZ0toS2/LcMtxy3TLdgt3C3gLfwtcgDyABADYQByAHag6CoAoOkqYQBzAOgA/gIAAW5yOC08LechcnQAoJwpgANla25wcnN0AJkpSC1NLVQtXi1iLYItYQBwAHAA4QAaHG8AdABoAGkAbgDnAKEXgAFoaXIAoSmzJFotbwBwAPQAdCVooJUh7wD4JgABaXVmLWotZwBtAOEAuygAAWJwbi14LXMjZXRuZXEAceCKIgD+AODLKgD+cyNldG5lcQBx4IsiAP4A4MwqAP4AAWhyhi2KLWUAdADhABIraSNhbmdsZQAAAWxyki2WLeUhZnQAoLIiaSJnaHQAAKCzInkAMmThIXNoAKCiIoABZWxyAKcttC24LWKiKCKuLQAAAACyLWEAcgAAoLsicQAAoFoi7CFpcACg7iIAAWJ0vC1eD2EA8gBfD3IAAOA12DPddAByAOkAlS1zAHUAAAFicM0t0C0A4IIi0iAA4IMi0iBwAGYAAOA12GfdcgBvAPAAWQt0AHIA6QCaLQABY3XkLegtcgAA4DXYy9wAAWJw7C30LW4AAAFFZXUt8S0A4IoiAP5uAAABRWV/LfktAOCLIgD+6SJnemFnAKCaKYADY2Vmb3BycwANLhAuJS4pLiMuLi40LukhcmN1YQABZGkULiEuAAFiZxguHC5hAHIAAKBfKmUAcaAnIgCgWSLlIXJwAKAYIXIAAOA12DTdcABmAADgNdho3WWgQCJhAHQA6ABqD2MAcgAA4DXYzNzjCuQRUC4AAFQuAABYLmIuAAAAAGMubS5wLnQuAAAAAIguki4AAJouJxIqEnQAcgDpAB0ScgAA4DXYNd0AAUFhWy5eLnIA8gDnAnIA8gCTB75jAAFBYWYuaS5yAPIA4AJyAPIAjAdhAPAAeh5pAHMAAKD7IoABZHB0APgReS6DLgABZmx9LoAuAOA12GnddQDzAP8RaQBtAOUABBIAAUFhiy6OLnIA8gDuAnIA8gCaBwABY3GVLgoScgAA4DXYzdwAAXB0nS6hLmwAdQDzACUScgDpACASAARhY2VmaW9zdbEuvC7ELsguzC7PLtQu2S5jAAABdXm2LrsudABlADuA/QD9QE9kAAFpecAuwy5yAGMAd2FLZG4AO4ClAKVAcgAA4DXYNt1jAHkAV2RwAGYAAOA12GrdYwByAADgNdjO3AABY23dLt8ueQBOZGwAO4D/AP9AAAVhY2RlZmhpb3N38y73Lv8uAi8MLxAvEy8YLx0vIi9jInV0ZQB6YQABYXn7Lv4u8iFvbn5hN2RvAHQAfGEAAWV0Bi8KL3QAcgDmAB8QYQC2Y3IAAOA12DfdYwB5ADZk5yJyYXJyAKDdIXAAZgAA4DXYa91jAHIAAOA12M/cAAFqbiYvKC8AoA0gagAAoAwg");
  var BinTrieFlags;
  (function(BinTrieFlags2) {
    BinTrieFlags2[BinTrieFlags2["VALUE_LENGTH"] = 49152] = "VALUE_LENGTH";
    BinTrieFlags2[BinTrieFlags2["FLAG13"] = 8192] = "FLAG13";
    BinTrieFlags2[BinTrieFlags2["BRANCH_LENGTH"] = 8064] = "BRANCH_LENGTH";
    BinTrieFlags2[BinTrieFlags2["JUMP_TABLE"] = 127] = "JUMP_TABLE";
  })(BinTrieFlags || (BinTrieFlags = {}));
  function _typeof(o) {
    "@babel/helpers - typeof";
    return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function(o2) {
      return typeof o2;
    } : function(o2) {
      return o2 && "function" == typeof Symbol && o2.constructor === Symbol && o2 !== Symbol.prototype ? "symbol" : typeof o2;
    }, _typeof(o);
  }
  function toPrimitive(t, r) {
    if ("object" != _typeof(t) || !t) return t;
    var e = t[Symbol.toPrimitive];
    if (void 0 !== e) {
      var i = e.call(t, r || "default");
      if ("object" != _typeof(i)) return i;
      throw new TypeError("@@toPrimitive must return a primitive value.");
    }
    return ("string" === r ? String : Number)(t);
  }
  function toPropertyKey(t) {
    var i = toPrimitive(t, "string");
    return "symbol" == _typeof(i) ? i : i + "";
  }
  function _defineProperty(e, r, t) {
    return (r = toPropertyKey(r)) in e ? Object.defineProperty(e, r, {
      value: t,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e[r] = t, e;
  }
  var CharCodes;
  (function(CharCodes2) {
    CharCodes2[CharCodes2["NUM"] = 35] = "NUM";
    CharCodes2[CharCodes2["SEMI"] = 59] = "SEMI";
    CharCodes2[CharCodes2["EQUALS"] = 61] = "EQUALS";
    CharCodes2[CharCodes2["ZERO"] = 48] = "ZERO";
    CharCodes2[CharCodes2["NINE"] = 57] = "NINE";
    CharCodes2[CharCodes2["LOWER_A"] = 97] = "LOWER_A";
    CharCodes2[CharCodes2["LOWER_F"] = 102] = "LOWER_F";
    CharCodes2[CharCodes2["LOWER_X"] = 120] = "LOWER_X";
    CharCodes2[CharCodes2["LOWER_Z"] = 122] = "LOWER_Z";
    CharCodes2[CharCodes2["UPPER_A"] = 65] = "UPPER_A";
    CharCodes2[CharCodes2["UPPER_F"] = 70] = "UPPER_F";
    CharCodes2[CharCodes2["UPPER_Z"] = 90] = "UPPER_Z";
  })(CharCodes || (CharCodes = {}));
  var TO_LOWER_BIT$1 = 32;
  function isNumber$1(code) {
    return code >= CharCodes.ZERO && code <= CharCodes.NINE;
  }
  function isHexadecimalCharacter(code) {
    return code >= CharCodes.UPPER_A && code <= CharCodes.UPPER_F || code >= CharCodes.LOWER_A && code <= CharCodes.LOWER_F;
  }
  function isAsciiAlphaNumeric(code) {
    return code >= CharCodes.UPPER_A && code <= CharCodes.UPPER_Z || code >= CharCodes.LOWER_A && code <= CharCodes.LOWER_Z || isNumber$1(code);
  }
  function isEntityInAttributeInvalidEnd$1(code) {
    return code === CharCodes.EQUALS || isAsciiAlphaNumeric(code);
  }
  var EntityDecoderState;
  (function(EntityDecoderState2) {
    EntityDecoderState2[EntityDecoderState2["EntityStart"] = 0] = "EntityStart";
    EntityDecoderState2[EntityDecoderState2["NumericStart"] = 1] = "NumericStart";
    EntityDecoderState2[EntityDecoderState2["NumericDecimal"] = 2] = "NumericDecimal";
    EntityDecoderState2[EntityDecoderState2["NumericHex"] = 3] = "NumericHex";
    EntityDecoderState2[EntityDecoderState2["NamedEntity"] = 4] = "NamedEntity";
  })(EntityDecoderState || (EntityDecoderState = {}));
  var DecodingMode$1;
  (function(DecodingMode2) {
    DecodingMode2[DecodingMode2["Legacy"] = 0] = "Legacy";
    DecodingMode2[DecodingMode2["Strict"] = 1] = "Strict";
    DecodingMode2[DecodingMode2["Attribute"] = 2] = "Attribute";
  })(DecodingMode$1 || (DecodingMode$1 = {}));
  var EntityDecoder = class {
    constructor(decodeTree, emitCodePoint, errors) {
      _defineProperty(this, "decodeTree", void 0);
      _defineProperty(this, "emitCodePoint", void 0);
      _defineProperty(this, "errors", void 0);
      _defineProperty(
        this,
        /** The current state of the decoder. */
        "state",
        EntityDecoderState.EntityStart
      );
      _defineProperty(
        this,
        /** Characters that were consumed while parsing an entity. */
        "consumed",
        1
      );
      _defineProperty(
        this,
        /**
        * The result of the entity.
        *
        * Either the result index of a numeric entity, or the codepoint of a
        * numeric entity.
        */
        "result",
        0
      );
      _defineProperty(
        this,
        /** The current index in the decode tree. */
        "treeIndex",
        0
      );
      _defineProperty(
        this,
        /** The number of characters that were consumed in excess. */
        "excess",
        1
      );
      _defineProperty(
        this,
        /** The mode in which the decoder is operating. */
        "decodeMode",
        DecodingMode$1.Strict
      );
      _defineProperty(
        this,
        /** The number of characters that have been consumed in the current run. */
        "runConsumed",
        0
      );
      this.decodeTree = decodeTree;
      this.emitCodePoint = emitCodePoint;
      this.errors = errors;
    }
    /**
    * Resets the instance to make it reusable.
    * @param decodeMode Entity decoding mode to use.
    */
    startEntity(decodeMode) {
      this.decodeMode = decodeMode;
      this.state = EntityDecoderState.EntityStart;
      this.result = 0;
      this.treeIndex = 0;
      this.excess = 1;
      this.consumed = 1;
      this.runConsumed = 0;
    }
    /**
    * Write an entity to the decoder. This can be called multiple times with partial entities.
    * If the entity is incomplete, the decoder will return -1.
    *
    * Mirrors the implementation of `getDecoder`, but with the ability to stop decoding if the
    * entity is incomplete, and resume when the next string is written.
    * @param input The string containing the entity (or a continuation of the entity).
    * @param offset The offset at which the entity begins. Should be 0 if this is not the first call.
    * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
    */
    write(input, offset) {
      switch (this.state) {
        case EntityDecoderState.EntityStart:
          if (input.charCodeAt(offset) === CharCodes.NUM) {
            this.state = EntityDecoderState.NumericStart;
            this.consumed += 1;
            return this.stateNumericStart(input, offset + 1);
          }
          this.state = EntityDecoderState.NamedEntity;
          return this.stateNamedEntity(input, offset);
        case EntityDecoderState.NumericStart:
          return this.stateNumericStart(input, offset);
        case EntityDecoderState.NumericDecimal:
          return this.stateNumericDecimal(input, offset);
        case EntityDecoderState.NumericHex:
          return this.stateNumericHex(input, offset);
        case EntityDecoderState.NamedEntity:
          return this.stateNamedEntity(input, offset);
      }
    }
    /**
    * Switches between the numeric decimal and hexadecimal states.
    *
    * Equivalent to the `Numeric character reference state` in the HTML spec.
    * @param input The string containing the entity (or a continuation of the entity).
    * @param offset The current offset.
    * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
    */
    stateNumericStart(input, offset) {
      if (offset >= input.length) return -1;
      if ((input.charCodeAt(offset) | TO_LOWER_BIT$1) === CharCodes.LOWER_X) {
        this.state = EntityDecoderState.NumericHex;
        this.consumed += 1;
        return this.stateNumericHex(input, offset + 1);
      }
      this.state = EntityDecoderState.NumericDecimal;
      return this.stateNumericDecimal(input, offset);
    }
    /**
    * Parses a hexadecimal numeric entity.
    *
    * Equivalent to the `Hexademical character reference state` in the HTML spec.
    * @param input The string containing the entity (or a continuation of the entity).
    * @param offset The current offset.
    * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
    */
    stateNumericHex(input, offset) {
      while (offset < input.length) {
        const char = input.charCodeAt(offset);
        if (isNumber$1(char) || isHexadecimalCharacter(char)) {
          const digit = char <= CharCodes.NINE ? char - CharCodes.ZERO : (char | TO_LOWER_BIT$1) - CharCodes.LOWER_A + 10;
          this.result = this.result * 16 + digit;
          this.consumed++;
          offset++;
        } else return this.emitNumericEntity(char, 3);
      }
      return -1;
    }
    /**
    * Parses a decimal numeric entity.
    *
    * Equivalent to the `Decimal character reference state` in the HTML spec.
    * @param input The string containing the entity (or a continuation of the entity).
    * @param offset The current offset.
    * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
    */
    stateNumericDecimal(input, offset) {
      while (offset < input.length) {
        const char = input.charCodeAt(offset);
        if (isNumber$1(char)) {
          this.result = this.result * 10 + (char - CharCodes.ZERO);
          this.consumed++;
          offset++;
        } else return this.emitNumericEntity(char, 2);
      }
      return -1;
    }
    /**
    * Validate and emit a numeric entity.
    *
    * Implements the logic from the `Hexademical character reference start
    * state` and `Numeric character reference end state` in the HTML spec.
    * @param lastCp The last code point of the entity. Used to see if the
    *               entity was terminated with a semicolon.
    * @param expectedLength The minimum number of characters that should be
    *                       consumed. Used to validate that at least one digit
    *                       was consumed.
    * @returns The number of characters that were consumed.
    */
    emitNumericEntity(lastCp, expectedLength) {
      if (this.consumed <= expectedLength) {
        var _this$errors;
        (_this$errors = this.errors) === null || _this$errors === void 0 || _this$errors.absenceOfDigitsInNumericCharacterReference(this.consumed);
        return 0;
      }
      if (lastCp === CharCodes.SEMI) this.consumed += 1;
      else if (this.decodeMode === DecodingMode$1.Strict) return 0;
      this.emitCodePoint(replaceCodePoint$1(this.result), this.consumed);
      if (this.errors) {
        if (lastCp !== CharCodes.SEMI) this.errors.missingSemicolonAfterCharacterReference();
        this.errors.validateNumericCharacterReference(this.result);
      }
      return this.consumed;
    }
    /**
    * Parses a named entity.
    *
    * Equivalent to the `Named character reference state` in the HTML spec.
    * @param input The string containing the entity (or a continuation of the entity).
    * @param offset The current offset.
    * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
    */
    stateNamedEntity(input, offset) {
      const { decodeTree } = this;
      let current = decodeTree[this.treeIndex];
      let valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
      while (offset < input.length) {
        if (valueLength === 0 && (current & BinTrieFlags.FLAG13) !== 0) {
          const runLength = (current & BinTrieFlags.BRANCH_LENGTH) >> 7;
          if (this.runConsumed === 0) {
            const firstChar = current & BinTrieFlags.JUMP_TABLE;
            if (input.charCodeAt(offset) !== firstChar) return this.result === 0 ? 0 : this.emitNotTerminatedNamedEntity();
            offset++;
            this.excess++;
            this.runConsumed++;
          }
          while (this.runConsumed < runLength) {
            if (offset >= input.length) return -1;
            const charIndexInPacked = this.runConsumed - 1;
            const packedWord = decodeTree[this.treeIndex + 1 + (charIndexInPacked >> 1)];
            const expectedChar = charIndexInPacked % 2 === 0 ? packedWord & 255 : packedWord >> 8 & 255;
            if (input.charCodeAt(offset) !== expectedChar) {
              this.runConsumed = 0;
              return this.result === 0 ? 0 : this.emitNotTerminatedNamedEntity();
            }
            offset++;
            this.excess++;
            this.runConsumed++;
          }
          this.runConsumed = 0;
          this.treeIndex += 1 + (runLength >> 1);
          current = decodeTree[this.treeIndex];
          valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
        }
        if (offset >= input.length) break;
        const char = input.charCodeAt(offset);
        if (char === CharCodes.SEMI && valueLength !== 0 && (current & BinTrieFlags.FLAG13) !== 0) return this.emitNamedEntityData(this.treeIndex, valueLength, this.consumed + this.excess);
        this.treeIndex = determineBranch(decodeTree, current, this.treeIndex + Math.max(1, valueLength), char);
        if (this.treeIndex < 0) return this.result === 0 || this.decodeMode === DecodingMode$1.Attribute && (valueLength === 0 || isEntityInAttributeInvalidEnd$1(char)) ? 0 : this.emitNotTerminatedNamedEntity();
        current = decodeTree[this.treeIndex];
        valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
        if (valueLength !== 0) {
          if (char === CharCodes.SEMI) return this.emitNamedEntityData(this.treeIndex, valueLength, this.consumed + this.excess);
          if (this.decodeMode !== DecodingMode$1.Strict && (current & BinTrieFlags.FLAG13) === 0) {
            this.result = this.treeIndex;
            this.consumed += this.excess;
            this.excess = 0;
          }
        }
        offset++;
        this.excess++;
      }
      return -1;
    }
    /**
    * Emit a named entity that was not terminated with a semicolon.
    * @returns The number of characters consumed.
    */
    emitNotTerminatedNamedEntity() {
      var _this$errors2;
      const { result, decodeTree } = this;
      const valueLength = (decodeTree[result] & BinTrieFlags.VALUE_LENGTH) >> 14;
      this.emitNamedEntityData(result, valueLength, this.consumed);
      (_this$errors2 = this.errors) === null || _this$errors2 === void 0 || _this$errors2.missingSemicolonAfterCharacterReference();
      return this.consumed;
    }
    /**
    * Emit a named entity.
    * @param result The index of the entity in the decode tree.
    * @param valueLength The number of bytes in the entity.
    * @param consumed The number of characters consumed.
    * @returns The number of characters consumed.
    */
    emitNamedEntityData(result, valueLength, consumed) {
      const { decodeTree } = this;
      this.emitCodePoint(valueLength === 1 ? decodeTree[result] & ~(BinTrieFlags.VALUE_LENGTH | BinTrieFlags.FLAG13) : decodeTree[result + 1], consumed);
      if (valueLength === 3) this.emitCodePoint(decodeTree[result + 2], consumed);
      return consumed;
    }
    /**
    * Signal to the parser that the end of the input was reached.
    *
    * Remaining data will be emitted and relevant errors will be produced.
    * @returns The number of characters consumed.
    */
    end() {
      switch (this.state) {
        case EntityDecoderState.NamedEntity:
          return this.result !== 0 && (this.decodeMode !== DecodingMode$1.Attribute || this.result === this.treeIndex) ? this.emitNotTerminatedNamedEntity() : 0;
        case EntityDecoderState.NumericDecimal:
          return this.emitNumericEntity(0, 2);
        case EntityDecoderState.NumericHex:
          return this.emitNumericEntity(0, 3);
        case EntityDecoderState.NumericStart:
          var _this$errors3;
          (_this$errors3 = this.errors) === null || _this$errors3 === void 0 || _this$errors3.absenceOfDigitsInNumericCharacterReference(this.consumed);
          return 0;
        case EntityDecoderState.EntityStart:
          return 0;
      }
    }
  };
  function getDecoder(decodeTree) {
    let returnValue = "";
    const decoder = new EntityDecoder(decodeTree, (data) => returnValue += String.fromCodePoint(data));
    return function decodeWithTrie(input, decodeMode) {
      let lastIndex = 0;
      let offset = 0;
      while ((offset = input.indexOf("&", offset)) >= 0) {
        returnValue += input.slice(lastIndex, offset);
        decoder.startEntity(decodeMode);
        const length = decoder.write(input, offset + 1);
        if (length < 0) {
          lastIndex = offset + decoder.end();
          break;
        }
        lastIndex = offset + length;
        offset = length === 0 ? lastIndex + 1 : lastIndex;
      }
      const result = returnValue + input.slice(lastIndex);
      returnValue = "";
      return result;
    };
  }
  function determineBranch(decodeTree, current, nodeIndex, char) {
    const branchCount = (current & BinTrieFlags.BRANCH_LENGTH) >> 7;
    const jumpOffset = current & BinTrieFlags.JUMP_TABLE;
    if (branchCount === 0) return jumpOffset !== 0 && char === jumpOffset ? nodeIndex : -1;
    if (jumpOffset) {
      const value = char - jumpOffset;
      return value < 0 || value >= branchCount ? -1 : decodeTree[nodeIndex + value] - 1;
    }
    const packedKeySlots = branchCount + 1 >> 1;
    let lo = 0;
    let hi = branchCount - 1;
    while (lo <= hi) {
      const mid = lo + hi >>> 1;
      const midKey = decodeTree[nodeIndex + (mid >> 1)] >> (mid & 1) * 8 & 255;
      if (midKey < char) lo = mid + 1;
      else if (midKey > char) hi = mid - 1;
      else return decodeTree[nodeIndex + packedKeySlots + mid];
    }
    return -1;
  }
  var htmlDecoder = /* @__PURE__ */ getDecoder(htmlDecodeTree);
  function decodeHTML(htmlString, mode = DecodingMode$1.Legacy) {
    return htmlDecoder(htmlString, mode);
  }
  function decodeHTMLAttribute$1(htmlAttribute) {
    return htmlDecoder(htmlAttribute, DecodingMode$1.Attribute);
  }
  var xmlCodeMap = /* @__PURE__ */ new Map([
    [34, "&quot;"],
    [38, "&amp;"],
    [39, "&apos;"],
    [60, "&lt;"],
    [62, "&gt;"]
  ]);
  var getCodePoint = typeof String.prototype.codePointAt === "function" ? (input, index) => input.codePointAt(index) : (c, index) => (c.charCodeAt(index) & 64512) === 55296 ? (c.charCodeAt(index) - 55296) * 1024 + c.charCodeAt(index + 1) - 56320 + 65536 : c.charCodeAt(index);
  var XML_BITSET_VALUE$1 = 1342177476;
  function encodeXML$1(input) {
    let out;
    let last = 0;
    const { length } = input;
    for (let index = 0; index < length; index++) {
      const char = input.charCodeAt(index);
      if (char < 128 && ((1342177476 >>> char & 1) === 0 || char >= 64 || char < 32)) continue;
      if (out === void 0) out = input.substring(0, index);
      else if (last !== index) out += input.substring(last, index);
      if (char < 64) {
        out += xmlCodeMap.get(char);
        last = index + 1;
        continue;
      }
      const cp = getCodePoint(input, index);
      out += `&#x${cp.toString(16)};`;
      if (cp !== char) index++;
      last = index + 1;
    }
    if (out === void 0) return input;
    if (last < length) out += input.substr(last);
    return out;
  }
  function getEscaper(regex, map) {
    return function escape(data) {
      let match;
      let lastIndex = 0;
      let result = "";
      while (match = regex.exec(data)) {
        if (lastIndex !== match.index) result += data.substring(lastIndex, match.index);
        result += map.get(match[0].charCodeAt(0));
        lastIndex = match.index + 1;
      }
      return result + data.substring(lastIndex);
    };
  }
  var escapeUTF8 = /* @__PURE__ */ getEscaper(/["&'<>]/g, xmlCodeMap);
  var escapeAttribute$1 = /* @__PURE__ */ getEscaper(/["&\u00A0]/g, /* @__PURE__ */ new Map([
    [34, "&quot;"],
    [38, "&amp;"],
    [160, "&nbsp;"]
  ]));
  var escapeText$1 = /* @__PURE__ */ getEscaper(/[&<>\u00A0]/g, /* @__PURE__ */ new Map([
    [38, "&amp;"],
    [60, "&lt;"],
    [62, "&gt;"],
    [160, "&nbsp;"]
  ]));
  function parseEncodeTrie(serialized) {
    const top = /* @__PURE__ */ new Map();
    const totalLength = serialized.length;
    let cursor = 0;
    let lastTopKey = -1;
    function readDiff() {
      const start = cursor;
      while (cursor < totalLength) {
        const char = serialized.charAt(cursor);
        if ((char < "0" || char > "9") && (char < "a" || char > "z")) break;
        cursor++;
      }
      if (cursor === start) return 0;
      return Number.parseInt(serialized.slice(start, cursor), 36);
    }
    function readEntity() {
      if (serialized[cursor] !== "&") throw new Error(`Child entry missing value near index ${cursor}`);
      const start = cursor;
      const end = serialized.indexOf(";", cursor + 1);
      if (end === -1) throw new Error(`Unterminated entity starting at index ${start}`);
      cursor = end + 1;
      return serialized.slice(start, cursor);
    }
    while (cursor < totalLength) {
      const keyDiff = readDiff();
      const key = lastTopKey === -1 ? keyDiff : lastTopKey + keyDiff + 1;
      let value;
      if (serialized[cursor] === "&") value = readEntity();
      if (serialized[cursor] === "{") {
        cursor++;
        let diff = readDiff();
        let childKey = diff;
        const firstValue2 = readEntity();
        if (serialized[cursor] === "{") throw new Error("Unexpected nested '{' beyond depth 2");
        if (serialized[cursor] === "}") {
          top.set(key, {
            value,
            next: childKey,
            nextValue: firstValue2
          });
          cursor++;
        } else {
          const childMap = /* @__PURE__ */ new Map([[childKey, firstValue2]]);
          let lastChildKey = childKey;
          while (cursor < totalLength && serialized[cursor] !== "}") {
            diff = readDiff();
            childKey = lastChildKey + diff + 1;
            const childValue = readEntity();
            if (serialized[cursor] === "{") throw new Error("Unexpected nested '{' beyond depth 2");
            childMap.set(childKey, childValue);
            lastChildKey = childKey;
          }
          if (serialized[cursor] !== "}") throw new Error("Unterminated child block");
          cursor++;
          top.set(key, {
            value,
            next: childMap
          });
        }
      } else if (value === void 0) throw new Error(`Malformed encode trie: missing value at index ${cursor}`);
      else top.set(key, value);
      lastTopKey = key;
    }
    return top;
  }
  var htmlTrie = /* @__PURE__ */ parseEncodeTrie("9&Tab;&NewLine;m&excl;&quot;&num;&dollar;&percnt;&amp;&apos;&lpar;&rpar;&ast;&plus;&comma;1&period;&sol;a&colon;&semi;&lt;{6he&nvlt;}&equals;{6hx&bne;}&gt;{6he&nvgt;}&quest;&commat;q&lbrack;&bsol;&rbrack;&Hat;&lowbar;&DiacriticalGrave;5{2y&fjlig;}k&lbrace;&verbar;&rbrace;y&nbsp;&iexcl;&cent;&pound;&curren;&yen;&brvbar;&sect;&die;&copy;&ordf;&laquo;&not;&shy;&circledR;&macr;&deg;&PlusMinus;&sup2;&sup3;&acute;&micro;&para;&centerdot;&cedil;&sup1;&ordm;&raquo;&frac14;&frac12;&frac34;&iquest;&Agrave;&Aacute;&Acirc;&Atilde;&Auml;&angst;&AElig;&Ccedil;&Egrave;&Eacute;&Ecirc;&Euml;&Igrave;&Iacute;&Icirc;&Iuml;&ETH;&Ntilde;&Ograve;&Oacute;&Ocirc;&Otilde;&Ouml;&times;&Oslash;&Ugrave;&Uacute;&Ucirc;&Uuml;&Yacute;&THORN;&szlig;&agrave;&aacute;&acirc;&atilde;&auml;&aring;&aelig;&ccedil;&egrave;&eacute;&ecirc;&euml;&igrave;&iacute;&icirc;&iuml;&eth;&ntilde;&ograve;&oacute;&ocirc;&otilde;&ouml;&div;&oslash;&ugrave;&uacute;&ucirc;&uuml;&yacute;&thorn;&yuml;&Amacr;&amacr;&Abreve;&abreve;&Aogon;&aogon;&Cacute;&cacute;&Ccirc;&ccirc;&Cdot;&cdot;&Ccaron;&ccaron;&Dcaron;&dcaron;&Dstrok;&dstrok;&Emacr;&emacr;2&Edot;&edot;&Eogon;&eogon;&Ecaron;&ecaron;&Gcirc;&gcirc;&Gbreve;&gbreve;&Gdot;&gdot;&Gcedil;1&Hcirc;&hcirc;&Hstrok;&hstrok;&Itilde;&itilde;&Imacr;&imacr;2&Iogon;&iogon;&Idot;&imath;&IJlig;&ijlig;&Jcirc;&jcirc;&Kcedil;&kcedil;&kgreen;&Lacute;&lacute;&Lcedil;&lcedil;&Lcaron;&lcaron;&Lmidot;&lmidot;&Lstrok;&lstrok;&Nacute;&nacute;&Ncedil;&ncedil;&Ncaron;&ncaron;&napos;&ENG;&eng;&Omacr;&omacr;2&Odblac;&odblac;&OElig;&oelig;&Racute;&racute;&Rcedil;&rcedil;&Rcaron;&rcaron;&Sacute;&sacute;&Scirc;&scirc;&Scedil;&scedil;&Scaron;&scaron;&Tcedil;&tcedil;&Tcaron;&tcaron;&Tstrok;&tstrok;&Utilde;&utilde;&Umacr;&umacr;&Ubreve;&ubreve;&Uring;&uring;&Udblac;&udblac;&Uogon;&uogon;&Wcirc;&wcirc;&Ycirc;&ycirc;&Yuml;&Zacute;&zacute;&Zdot;&zdot;&Zcaron;&zcaron;j&fnof;y&imped;1r&gacute;1t&jmath;3y&circ;&caron;g&breve;&DiacriticalDot;&ring;&ogon;&DiacriticalTilde;&dblac;1f&DownBreve;3j&Alpha;&Beta;&Gamma;&Delta;&Epsilon;&Zeta;&Eta;&Theta;&Iota;&Kappa;&Lambda;&Mu;&Nu;&Xi;&Omicron;&Pi;&Rho;1&Sigma;&Tau;&Upsilon;&Phi;&Chi;&Psi;&ohm;7&alpha;&beta;&gamma;&delta;&epsi;&zeta;&eta;&theta;&iota;&kappa;&lambda;&mu;&nu;&xi;&omicron;&pi;&rho;&sigmaf;&sigma;&tau;&upsi;&phi;&chi;&psi;&omega;7&thetasym;&Upsi;2&phiv;&piv;5&Gammad;&digamma;i&kappav;&rhov;3&epsiv;&backepsilon;a&IOcy;&DJcy;&GJcy;&Jukcy;&DScy;&Iukcy;&YIcy;&Jsercy;&LJcy;&NJcy;&TSHcy;&KJcy;1&Ubrcy;&DZcy;&Acy;&Bcy;&Vcy;&Gcy;&Dcy;&IEcy;&ZHcy;&Zcy;&Icy;&Jcy;&Kcy;&Lcy;&Mcy;&Ncy;&Ocy;&Pcy;&Rcy;&Scy;&Tcy;&Ucy;&Fcy;&KHcy;&TScy;&CHcy;&SHcy;&SHCHcy;&HARDcy;&Ycy;&SOFTcy;&Ecy;&YUcy;&YAcy;&acy;&bcy;&vcy;&gcy;&dcy;&iecy;&zhcy;&zcy;&icy;&jcy;&kcy;&lcy;&mcy;&ncy;&ocy;&pcy;&rcy;&scy;&tcy;&ucy;&fcy;&khcy;&tscy;&chcy;&shcy;&shchcy;&hardcy;&ycy;&softcy;&ecy;&yucy;&yacy;1&iocy;&djcy;&gjcy;&jukcy;&dscy;&iukcy;&yicy;&jsercy;&ljcy;&njcy;&tshcy;&kjcy;1&ubrcy;&dzcy;5gi&ensp;&emsp;&emsp13;&emsp14;1&numsp;&puncsp;&ThinSpace;&hairsp;&NegativeMediumSpace;&zwnj;&zwj;&lrm;&rlm;&dash;2&ndash;&mdash;&horbar;&Verbar;1&lsquo;&CloseCurlyQuote;&lsquor;1&ldquo;&CloseCurlyDoubleQuote;&bdquo;1&dagger;&Dagger;&bull;2&nldr;&hellip;9&permil;&pertenk;&prime;&Prime;&tprime;&backprime;3&lsaquo;&rsaquo;3&oline;2&caret;1&hybull;&frasl;a&bsemi;7&qprime;7&MediumSpace;{6bu&ThickSpace;}&NoBreak;&af;&InvisibleTimes;&ic;20&euro;1a&tdot;&DotDot;11&complexes;2&incare;4&gscr;&hamilt;&Hfr;&Hopf;&planckh;&hbar;&imagline;&Ifr;&lagran;&ell;1&naturals;&numero;&copysr;&weierp;&Popf;&Qopf;&realine;&real;&reals;&rx;3&trade;1&integers;2&mho;&zeetrf;&iiota;2&bernou;&Cayleys;1&escr;&Escr;&Fouriertrf;1&Mellintrf;&order;&alefsym;&beth;&gimel;&daleth;c&CapitalDifferentialD;&dd;&ee;&ii;a&frac13;&frac23;&frac15;&frac25;&frac35;&frac45;&frac16;&frac56;&frac18;&frac38;&frac58;&frac78;1d&larr;&ShortUpArrow;&rarr;&darr;&harr;&updownarrow;&nwarr;&nearr;&LowerRightArrow;&LowerLeftArrow;&nlarr;&nrarr;1&rarrw;{mw&nrarrw;}&Larr;&Uarr;&Rarr;&Darr;&larrtl;&rarrtl;&LeftTeeArrow;&mapstoup;&map;&DownTeeArrow;1&hookleftarrow;&hookrightarrow;&larrlp;&looparrowright;&harrw;&nharr;1&lsh;&rsh;&ldsh;&rdsh;1&crarr;&cularr;&curarr;2&circlearrowleft;&circlearrowright;&leftharpoonup;&DownLeftVector;&RightUpVector;&LeftUpVector;&rharu;&DownRightVector;&dharr;&dharl;&RightArrowLeftArrow;&udarr;&LeftArrowRightArrow;&leftleftarrows;&upuparrows;&rightrightarrows;&ddarr;&leftrightharpoons;&Equilibrium;&nlArr;&nhArr;&nrArr;&DoubleLeftArrow;&DoubleUpArrow;&DoubleRightArrow;&dArr;&DoubleLeftRightArrow;&DoubleUpDownArrow;&nwArr;&neArr;&seArr;&swArr;&lAarr;&rAarr;1&zigrarr;6&larrb;&rarrb;f&DownArrowUpArrow;7&loarr;&roarr;&hoarr;&forall;&comp;&part;{mw&npart;}&exist;&nexist;&empty;1&Del;&Element;&NotElement;1&ni;&notni;2&prod;&coprod;&sum;&minus;&MinusPlus;&dotplus;1&Backslash;&lowast;&compfn;1&radic;2&prop;&infin;&angrt;&ang;{6he&nang;}&angmsd;&angsph;&mid;&nmid;&DoubleVerticalBar;&NotDoubleVerticalBar;&and;&or;&cap;{1e68&caps;}&cup;{1e68&cups;}&int;&Int;&iiint;&conint;&Conint;&Cconint;&cwint;&ClockwiseContourIntegral;&awconint;&there4;&becaus;&ratio;&Colon;&dotminus;1&mDDot;&homtht;&sim;{6he&nvsim;}&backsim;{mp&race;}&ac;{mr&acE;}&acd;&VerticalTilde;&NotTilde;&eqsim;{mw&nesim;}&sime;&NotTildeEqual;&cong;&simne;&ncong;&ap;&nap;&ape;&apid;{mw&napid;}&backcong;&asympeq;{6he&nvap;}&bump;{mw&nbump;}&bumpe;{mw&nbumpe;}&doteq;{mw&nedot;}&doteqdot;&efDot;&erDot;&Assign;&ecolon;&ecir;&circeq;1&wedgeq;&veeeq;1&triangleq;2&equest;&ne;&Congruent;{6hx&bnequiv;}&nequiv;1&le;{6he&nvle;}&ge;{6he&nvge;}&lE;{mw&nlE;}&gE;{mw&ngE;}&lnE;{1e68&lvertneqq;}&gnE;{1e68&gvertneqq;}&ll;{mw&nLtv;5uh&nLt;}&gg;{mw&nGtv;5uh&nGt;}&between;&NotCupCap;&nless;&ngt;&nle;&nge;&lesssim;&GreaterTilde;&nlsim;&ngsim;&LessGreater;&gl;&NotLessGreater;&NotGreaterLess;&pr;&sc;&prcue;&sccue;&PrecedesTilde;&scsim;{mw&NotSucceedsTilde;}&NotPrecedes;&NotSucceeds;&sub;{6he&NotSubset;}&sup;{6he&NotSuperset;}&nsub;&nsup;&sube;&supe;&NotSubsetEqual;&NotSupersetEqual;&subne;{1e68&varsubsetneq;}&supne;{1e68&varsupsetneq;}1&cupdot;&UnionPlus;&sqsub;{mw&NotSquareSubset;}&sqsup;{mw&NotSquareSuperset;}&sqsube;&sqsupe;&sqcap;{1e68&sqcaps;}&sqcup;{1e68&sqcups;}&CirclePlus;&CircleMinus;&CircleTimes;&osol;&CircleDot;&circledcirc;&circledast;1&circleddash;&boxplus;&boxminus;&boxtimes;&dotsquare;&RightTee;&dashv;&DownTee;&bot;1&models;&DoubleRightTee;&Vdash;&Vvdash;&VDash;&nvdash;&nvDash;&nVdash;&nVDash;&prurel;1&LeftTriangle;&RightTriangle;&LeftTriangleEqual;{6he&nvltrie;}&RightTriangleEqual;{6he&nvrtrie;}&origof;&imof;&multimap;&hercon;&intcal;&veebar;1&barvee;&angrtvb;&lrtri;&bigwedge;&bigvee;&bigcap;&bigcup;&diam;&sdot;&sstarf;&divideontimes;&bowtie;&ltimes;&rtimes;&leftthreetimes;&rightthreetimes;&backsimeq;&curlyvee;&curlywedge;&Sub;&Sup;&Cap;&Cup;&fork;&epar;&lessdot;&gtdot;&Ll;{mw&nLl;}&Gg;{mw&nGg;}&leg;{1e68&lesg;}&gel;{1e68&gesl;}2&cuepr;&cuesc;&NotPrecedesSlantEqual;&NotSucceedsSlantEqual;&NotSquareSubsetEqual;&NotSquareSupersetEqual;2&lnsim;&gnsim;&precnsim;&scnsim;&nltri;&NotRightTriangle;&nltrie;&NotRightTriangleEqual;&vellip;&ctdot;&utdot;&dtdot;&disin;&isinsv;&isins;&isindot;{mw&notindot;}&notinvc;&notinvb;1&isinE;{mw&notinE;}&nisd;&xnis;&nis;&notnivc;&notnivb;6&barwed;&Barwed;1&lceil;&rceil;&LeftFloor;&rfloor;&drcrop;&dlcrop;&urcrop;&ulcrop;&bnot;1&profline;&profsurf;1&telrec;&target;5&ulcorn;&urcorn;&dlcorn;&drcorn;2&frown;&smile;9&cylcty;&profalar;7&topbot;6&ovbar;1&solbar;1o&angzarr;1f&lmoustache;&rmoustache;2&OverBracket;&bbrk;&bbrktbrk;11&OverParenthesis;&UnderParenthesis;&OverBrace;&UnderBrace;2&trpezium;4&elinters;1n&blank;4k&circledS;1j&boxh;1&boxv;9&boxdr;3&boxdl;3&boxur;3&boxul;3&boxvr;7&boxvl;7&boxhd;7&boxhu;7&boxvh;j&boxH;&boxV;&boxdR;&boxDr;&boxDR;&boxdL;&boxDl;&boxDL;&boxuR;&boxUr;&boxUR;&boxuL;&boxUl;&boxUL;&boxvR;&boxVr;&boxVR;&boxvL;&boxVl;&boxVL;&boxHd;&boxhD;&boxHD;&boxHu;&boxhU;&boxHU;&boxvH;&boxVh;&boxVH;j&uhblk;3&lhblk;3&block;8&blk14;&blk12;&blk34;d&square;8&blacksquare;&EmptyVerySmallSquare;1&rect;&marker;2&fltns;1&bigtriangleup;&blacktriangle;&triangle;2&blacktriangleright;&rtri;3&bigtriangledown;&blacktriangledown;&dtri;2&blacktriangleleft;&ltri;6&loz;&cir;w&tridot;2&bigcirc;8&ultri;&urtri;&lltri;&EmptySmallSquare;&FilledSmallSquare;8&bigstar;&star;7&phone;1d&female;1&male;t&spades;2&clubs;1&hearts;&diamondsuit;3&sung;2&flat;&natural;&sharp;4j&check;3&cross;8&malt;l&sext;x&VerticalSeparator;p&lbbrk;&rbbrk;2c&bsolhsub;&suphsol;s&LeftDoubleBracket;&RightDoubleBracket;&lang;&rang;&Lang;&Rang;&loang;&roang;7&longleftarrow;&longrightarrow;&longleftrightarrow;&DoubleLongLeftArrow;&DoubleLongRightArrow;&DoubleLongLeftRightArrow;1&longmapsto;2&dzigrarr;76&nvlArr;&nvrArr;&nvHarr;&Map;6&lbarr;&bkarow;&lBarr;&dbkarow;&drbkarow;&DDotrahd;&UpArrowBar;&DownArrowBar;2&Rarrtl;2&latail;&ratail;&lAtail;&rAtail;&larrfs;&rarrfs;&larrbfs;&rarrbfs;2&nwarhk;&nearhk;&hksearow;&hkswarow;&nwnear;&nesear;&seswar;&swnwar;8&rarrc;{mw&nrarrc;}1&cudarrr;&ldca;&rdca;&cudarrl;&larrpl;2&curarrm;&cularrp;7&rarrpl;2&harrcir;&Uarrocir;&lurdshar;&ldrushar;2&LeftRightVector;&RightUpDownVector;&DownLeftRightVector;&LeftUpDownVector;&LeftVectorBar;&RightVectorBar;&RightUpVectorBar;&RightDownVectorBar;&DownLeftVectorBar;&DownRightVectorBar;&LeftUpVectorBar;&LeftDownVectorBar;&LeftTeeVector;&RightTeeVector;&RightUpTeeVector;&RightDownTeeVector;&DownLeftTeeVector;&DownRightTeeVector;&LeftUpTeeVector;&LeftDownTeeVector;&lHar;&uHar;&rHar;&dHar;&luruhar;&ldrdhar;&ruluhar;&rdldhar;&lharul;&llhard;&rharul;&lrhard;&udhar;&duhar;&RoundImplies;&erarr;&simrarr;&larrsim;&rarrsim;&rarrap;&ltlarr;1&gtrarr;&subrarr;1&suplarr;&lfisht;&rfisht;&ufisht;&dfisht;5&lopar;&ropar;4&lbrke;&rbrke;&lbrkslu;&rbrksld;&lbrksld;&rbrkslu;&langd;&rangd;&lparlt;&rpargt;&gtlPar;&ltrPar;3&vzigzag;1&vangrt;&angrtvbd;6&ange;&range;&dwangle;&uwangle;&angmsdaa;&angmsdab;&angmsdac;&angmsdad;&angmsdae;&angmsdaf;&angmsdag;&angmsdah;&bemptyv;&demptyv;&cemptyv;&raemptyv;&laemptyv;&ohbar;&omid;&opar;1&operp;1&olcross;&odsold;1&olcir;&ofcir;&olt;&ogt;&cirscir;&cirE;&solb;&bsolb;3&boxbox;3&trisb;&rtriltri;&LeftTriangleBar;{mw&NotLeftTriangleBar;}&RightTriangleBar;{mw&NotRightTriangleBar;}b&iinfin;&infintie;&nvinfin;4&eparsl;&smeparsl;&eqvparsl;5&blacklozenge;8&RuleDelayed;1&dsol;9&bigodot;&bigoplus;&bigotimes;1&biguplus;1&bigsqcup;5&iiiint;&fpartint;2&cirfnint;&awint;&rppolint;&scpolint;&npolint;&pointint;&quatint;&intlarhk;a&pluscir;&plusacir;&simplus;&plusdu;&plussim;&plustwo;1&mcomma;&minusdu;2&loplus;&roplus;&Cross;&timesd;&timesbar;1&smashp;&lotimes;&rotimes;&otimesas;&Otimes;&odiv;&triplus;&triminus;&tritime;&intprod;2&amalg;&capdot;1&ncup;&ncap;&capand;&cupor;&cupcap;&capcup;&cupbrcap;&capbrcup;&cupcup;&capcap;&ccups;&ccaps;2&ccupssm;2&And;&Or;&andand;&oror;&orslope;&andslope;1&andv;&orv;&andd;&ord;1&wedbar;6&sdote;3&simdot;2&congdot;{mw&ncongdot;}&easter;&apacir;&apE;{mw&napE;}&eplus;&pluse;&Esim;&Colone;&Equal;1&ddotseq;&equivDD;&ltcir;&gtcir;&ltquest;&gtquest;&leqslant;{mw&nleqslant;}&geqslant;{mw&ngeqslant;}&lesdot;&gesdot;&lesdoto;&gesdoto;&lesdotor;&gesdotol;&lap;&gap;&lne;&gne;&lnap;&gnap;&lEg;&gEl;&lsime;&gsime;&lsimg;&gsiml;&lgE;&glE;&lesges;&gesles;&els;&egs;&elsdot;&egsdot;&el;&eg;2&siml;&simg;&simlE;&simgE;&LessLess;{mw&NotNestedLessLess;}&GreaterGreater;{mw&NotNestedGreaterGreater;}1&glj;&gla;&ltcc;&gtcc;&lescc;&gescc;&smt;&lat;&smte;{1e68&smtes;}&late;{1e68&lates;}&bumpE;&PrecedesEqual;{mw&NotPrecedesEqual;}&sce;{mw&NotSucceedsEqual;}2&prE;&scE;&precneqq;&scnE;&prap;&scap;&precnapprox;&scnap;&Pr;&Sc;&subdot;&supdot;&subplus;&supplus;&submult;&supmult;&subedot;&supedot;&subE;{mw&nsubE;}&supE;{mw&nsupE;}&subsim;&supsim;2&subnE;{1e68&varsubsetneqq;}&supnE;{1e68&varsupsetneqq;}2&csub;&csup;&csube;&csupe;&subsup;&supsub;&subsub;&supsup;&suphsub;&supdsub;&forkv;&topfork;&mlcp;8&Dashv;1&Vdashl;&Barv;&vBar;&vBarv;1&Vbar;&Not;&bNot;&rnmid;&cirmid;&midcir;&topcir;&nhpar;&parsim;9&parsl;{6hx&nparsl;}y7r{17ks&Ascr;1&Cscr;&Dscr;2&Gscr;2&Jscr;&Kscr;2&Nscr;&Oscr;&Pscr;&Qscr;1&Sscr;&Tscr;&Uscr;&Vscr;&Wscr;&Xscr;&Yscr;&Zscr;&ascr;&bscr;&cscr;&dscr;1&fscr;1&hscr;&iscr;&jscr;&kscr;&lscr;&mscr;&nscr;1&pscr;&qscr;&rscr;&sscr;&tscr;&uscr;&vscr;&wscr;&xscr;&yscr;&zscr;1g&Afr;&Bfr;1&Dfr;&Efr;&Ffr;&Gfr;2&Jfr;&Kfr;&Lfr;&Mfr;&Nfr;&Ofr;&Pfr;&Qfr;1&Sfr;&Tfr;&Ufr;&Vfr;&Wfr;&Xfr;&Yfr;1&afr;&bfr;&cfr;&dfr;&efr;&ffr;&gfr;&hfr;&ifr;&jfr;&kfr;&lfr;&mfr;&nfr;&ofr;&pfr;&qfr;&rfr;&sfr;&tfr;&ufr;&vfr;&wfr;&xfr;&yfr;&zfr;&Aopf;&Bopf;1&Dopf;&Eopf;&Fopf;&Gopf;1&Iopf;&Jopf;&Kopf;&Lopf;&Mopf;1&Oopf;3&Sopf;&Topf;&Uopf;&Vopf;&Wopf;&Xopf;&Yopf;1&aopf;&bopf;&copf;&dopf;&eopf;&fopf;&gopf;&hopf;&iopf;&jopf;&kopf;&lopf;&mopf;&nopf;&oopf;&popf;&qopf;&ropf;&sopf;&topf;&uopf;&vopf;&wopf;&xopf;&yopf;&zopf;}6ve&fflig;&filig;&fllig;&ffilig;&ffllig;");
  var HTML_BITSET = /* @__PURE__ */ new Uint32Array([
    5632,
    4227923966,
    4160749569,
    939524097
  ]);
  var XML_BITSET = /* @__PURE__ */ new Uint32Array([
    0,
    XML_BITSET_VALUE$1,
    0,
    0
  ]);
  function encodeHTML(input) {
    return encodeHTMLTrieRe(HTML_BITSET, input);
  }
  function encodeNonAsciiHTML(input) {
    return encodeHTMLTrieRe(XML_BITSET, input);
  }
  function encodeHTMLTrieRe(bitset, input) {
    let out;
    let last = 0;
    const { length } = input;
    for (let index = 0; index < length; index++) {
      const char = input.charCodeAt(index);
      if (char < 128 && !(bitset[char >>> 5] >>> char & 1)) continue;
      if (out === void 0) out = input.substring(0, index);
      else if (last !== index) out += input.substring(last, index);
      let node = htmlTrie.get(char);
      if (typeof node === "object") {
        if (index + 1 < length) {
          const nextChar = input.charCodeAt(index + 1);
          const value = typeof node.next === "number" ? node.next === nextChar ? node.nextValue : void 0 : node.next.get(nextChar);
          if (value !== void 0) {
            out += value;
            index++;
            last = index + 1;
            continue;
          }
        }
        node = node.value;
      }
      if (node === void 0) {
        const cp = getCodePoint(input, index);
        out += `&#x${cp.toString(16)};`;
        if (cp !== char) index++;
        last = index + 1;
      } else {
        out += node;
        last = index + 1;
      }
    }
    if (out === void 0) return input;
    if (last < length) out += input.substr(last);
    return out;
  }
  var EntityLevel;
  (function(EntityLevel2) {
    EntityLevel2[EntityLevel2["XML"] = 0] = "XML";
    EntityLevel2[EntityLevel2["HTML"] = 1] = "HTML";
  })(EntityLevel || (EntityLevel = {}));
  var EncodingMode;
  (function(EncodingMode2) {
    EncodingMode2[EncodingMode2["UTF8"] = 0] = "UTF8";
    EncodingMode2[EncodingMode2["ASCII"] = 1] = "ASCII";
    EncodingMode2[EncodingMode2["Extensive"] = 2] = "Extensive";
    EncodingMode2[EncodingMode2["Attribute"] = 3] = "Attribute";
    EncodingMode2[EncodingMode2["Text"] = 4] = "Text";
  })(EncodingMode || (EncodingMode = {}));
  function encode(input, options = EntityLevel.XML) {
    const { mode = EncodingMode.Extensive, level = EntityLevel.XML } = typeof options === "number" ? { level: options } : options;
    switch (mode) {
      case EncodingMode.UTF8:
        return escapeUTF8(input);
      case EncodingMode.Attribute:
        return escapeAttribute$1(input);
      case EncodingMode.Text:
        return escapeText$1(input);
      case EncodingMode.ASCII:
        return level === EntityLevel.HTML ? encodeNonAsciiHTML(input) : encodeXML$1(input);
      case EncodingMode.Extensive:
      default:
        return level === EntityLevel.HTML ? encodeHTML(input) : encodeXML$1(input);
    }
  }
  var Node = class {
    constructor(parentNode = null, range) {
      this.parentNode = parentNode;
      this.childNodes = [];
      Object.defineProperty(this, "range", {
        enumerable: false,
        writable: true,
        configurable: true,
        value: range !== null && range !== void 0 ? range : [-1, -1]
      });
    }
    /**
    * Remove current node
    */
    remove() {
      if (this.parentNode) {
        const children = this.parentNode.childNodes;
        this.parentNode.childNodes = children.filter((child) => {
          return this !== child;
        });
        this.parentNode = null;
      }
      return this;
    }
    get innerText() {
      return this.rawText;
    }
    get textContent() {
      return decodeHTML(this.rawText);
    }
    set textContent(val) {
      this.rawText = encode(val);
    }
  };
  var NodeType = /* @__PURE__ */ (function(NodeType2) {
    NodeType2[NodeType2["ELEMENT_NODE"] = 1] = "ELEMENT_NODE";
    NodeType2[NodeType2["TEXT_NODE"] = 3] = "TEXT_NODE";
    NodeType2[NodeType2["COMMENT_NODE"] = 8] = "COMMENT_NODE";
    return NodeType2;
  })(NodeType || {});
  var CommentNode = class CommentNode2 extends Node {
    clone() {
      return new CommentNode2(this.rawText, null, void 0, this.rawTagName);
    }
    constructor(rawText, parentNode = null, range, rawTagName = "!--") {
      super(parentNode, range);
      this.rawText = rawText;
      this.rawTagName = rawTagName;
      this.nodeType = 8;
    }
    /**
    * Get unescaped text value of current node and its children.
    * @return {string} text content
    */
    get text() {
      return this.rawText;
    }
    toString() {
      return `<!--${this.rawText}-->`;
    }
  };
  function trueFunc$1() {
    return true;
  }
  function falseFunc$1() {
    return false;
  }
  var SelectorType;
  (function(SelectorType2) {
    SelectorType2["Attribute"] = "attribute";
    SelectorType2["Pseudo"] = "pseudo";
    SelectorType2["PseudoElement"] = "pseudo-element";
    SelectorType2["Tag"] = "tag";
    SelectorType2["Universal"] = "universal";
    SelectorType2["Adjacent"] = "adjacent";
    SelectorType2["Child"] = "child";
    SelectorType2["Descendant"] = "descendant";
    SelectorType2["Parent"] = "parent";
    SelectorType2["Sibling"] = "sibling";
    SelectorType2["ColumnCombinator"] = "column-combinator";
  })(SelectorType || (SelectorType = {}));
  var AttributeAction;
  (function(AttributeAction2) {
    AttributeAction2["Any"] = "any";
    AttributeAction2["Element"] = "element";
    AttributeAction2["End"] = "end";
    AttributeAction2["Equals"] = "equals";
    AttributeAction2["Exists"] = "exists";
    AttributeAction2["Hyphen"] = "hyphen";
    AttributeAction2["Not"] = "not";
    AttributeAction2["Start"] = "start";
  })(AttributeAction || (AttributeAction = {}));
  var reName = /^[^#\\{}@(]?(?:\\(?:[\da-f]{1,6}\s?|.)|[\w\u00B0-\uFFFF-])+/;
  var reEscape = /\\([\da-f]{1,6}\s?|(\s)|.)/gi;
  var CharCode;
  (function(CharCode2) {
    CharCode2[CharCode2["LeftParenthesis"] = 40] = "LeftParenthesis";
    CharCode2[CharCode2["RightParenthesis"] = 41] = "RightParenthesis";
    CharCode2[CharCode2["LeftSquareBracket"] = 91] = "LeftSquareBracket";
    CharCode2[CharCode2["RightSquareBracket"] = 93] = "RightSquareBracket";
    CharCode2[CharCode2["Comma"] = 44] = "Comma";
    CharCode2[CharCode2["Period"] = 46] = "Period";
    CharCode2[CharCode2["Colon"] = 58] = "Colon";
    CharCode2[CharCode2["SingleQuote"] = 39] = "SingleQuote";
    CharCode2[CharCode2["DoubleQuote"] = 34] = "DoubleQuote";
    CharCode2[CharCode2["Plus"] = 43] = "Plus";
    CharCode2[CharCode2["Tilde"] = 126] = "Tilde";
    CharCode2[CharCode2["QuestionMark"] = 63] = "QuestionMark";
    CharCode2[CharCode2["ExclamationMark"] = 33] = "ExclamationMark";
    CharCode2[CharCode2["Slash"] = 47] = "Slash";
    CharCode2[CharCode2["Equal"] = 61] = "Equal";
    CharCode2[CharCode2["Dollar"] = 36] = "Dollar";
    CharCode2[CharCode2["Pipe"] = 124] = "Pipe";
    CharCode2[CharCode2["Circumflex"] = 94] = "Circumflex";
    CharCode2[CharCode2["Asterisk"] = 42] = "Asterisk";
    CharCode2[CharCode2["GreaterThan"] = 62] = "GreaterThan";
    CharCode2[CharCode2["LessThan"] = 60] = "LessThan";
    CharCode2[CharCode2["Hash"] = 35] = "Hash";
    CharCode2[CharCode2["LowerI"] = 105] = "LowerI";
    CharCode2[CharCode2["LowerS"] = 115] = "LowerS";
    CharCode2[CharCode2["BackSlash"] = 92] = "BackSlash";
    CharCode2[CharCode2["Space"] = 32] = "Space";
    CharCode2[CharCode2["Tab"] = 9] = "Tab";
    CharCode2[CharCode2["NewLine"] = 10] = "NewLine";
    CharCode2[CharCode2["FormFeed"] = 12] = "FormFeed";
    CharCode2[CharCode2["CarriageReturn"] = 13] = "CarriageReturn";
  })(CharCode || (CharCode = {}));
  var actionTypes = /* @__PURE__ */ new Map([
    [CharCode.Tilde, AttributeAction.Element],
    [CharCode.Circumflex, AttributeAction.Start],
    [CharCode.Dollar, AttributeAction.End],
    [CharCode.Asterisk, AttributeAction.Any],
    [CharCode.ExclamationMark, AttributeAction.Not],
    [CharCode.Pipe, AttributeAction.Hyphen]
  ]);
  var unpackPseudos = /* @__PURE__ */ new Set([
    "has",
    "not",
    "matches",
    "is",
    "where",
    "host",
    "host-context"
  ]);
  var pseudosToPseudoElements = /* @__PURE__ */ new Set([
    "before",
    "after",
    "first-line",
    "first-letter"
  ]);
  function isTraversal$1(selector) {
    switch (selector.type) {
      case SelectorType.Adjacent:
      case SelectorType.Child:
      case SelectorType.Descendant:
      case SelectorType.Parent:
      case SelectorType.Sibling:
      case SelectorType.ColumnCombinator:
        return true;
      case SelectorType.Attribute:
      case SelectorType.Pseudo:
      case SelectorType.PseudoElement:
      case SelectorType.Tag:
      case SelectorType.Universal:
        return false;
    }
  }
  var stripQuotesFromPseudos = /* @__PURE__ */ new Set(["contains", "icontains"]);
  function funescape(_, escaped, escapedWhitespace) {
    const codePoint = Number.parseInt(escaped, 16);
    if (Number.isNaN(codePoint) || escapedWhitespace) return escaped;
    if (codePoint === 0 || codePoint > 1114111) return "\uFFFD";
    return String.fromCodePoint(codePoint);
  }
  function unescapeCSS(cssString) {
    return cssString.replace(reEscape, funescape);
  }
  function isQuote(c) {
    return c === CharCode.SingleQuote || c === CharCode.DoubleQuote;
  }
  function isWhitespace(c) {
    return c === CharCode.Space || c === CharCode.Tab || c === CharCode.NewLine || c === CharCode.FormFeed || c === CharCode.CarriageReturn;
  }
  function parse$3(selector) {
    const subselects2 = [];
    const endIndex = parseSelector(subselects2, selector, 0);
    if (endIndex < selector.length) throw new Error(`Unmatched selector: ${selector.slice(endIndex)}`);
    return subselects2;
  }
  function parseSelector(subselects2, selector, selectorIndex) {
    let tokens = [];
    function getName2(offset) {
      const match = selector.slice(selectorIndex + offset).match(reName);
      if (!match) throw new Error(`Expected name, found ${selector.slice(selectorIndex)}`);
      const [name] = match;
      selectorIndex += offset + name.length;
      return unescapeCSS(name);
    }
    function stripWhitespace(offset) {
      selectorIndex += offset;
      while (selectorIndex < selector.length && isWhitespace(selector.charCodeAt(selectorIndex))) selectorIndex++;
    }
    function readValueWithParenthesis() {
      selectorIndex += 1;
      const start = selectorIndex;
      for (let counter = 1; selectorIndex < selector.length; selectorIndex++) switch (selector.charCodeAt(selectorIndex)) {
        case CharCode.BackSlash:
          selectorIndex += 1;
          break;
        case CharCode.LeftParenthesis:
          counter += 1;
          break;
        case CharCode.RightParenthesis:
          counter -= 1;
          if (counter === 0) return unescapeCSS(selector.slice(start, selectorIndex++));
      }
      throw new Error("Parenthesis not matched");
    }
    function ensureNotTraversal() {
      if (tokens.length > 0 && isTraversal$1(tokens[tokens.length - 1])) throw new Error("Did not expect successive traversals.");
    }
    function addTraversal(type) {
      if (tokens.length > 0 && tokens[tokens.length - 1].type === SelectorType.Descendant) {
        tokens[tokens.length - 1].type = type;
        return;
      }
      ensureNotTraversal();
      tokens.push({ type });
    }
    function addSpecialAttribute(name, action) {
      tokens.push({
        type: SelectorType.Attribute,
        name,
        action,
        value: getName2(1),
        namespace: null,
        ignoreCase: "quirks"
      });
    }
    function finalizeSubselector() {
      if (tokens.length > 0 && tokens[tokens.length - 1].type === SelectorType.Descendant) tokens.pop();
      if (tokens.length === 0) throw new Error("Empty sub-selector");
      subselects2.push(tokens);
    }
    stripWhitespace(0);
    if (selector.length === selectorIndex) return selectorIndex;
    const stack = [];
    loop: while (selectorIndex < selector.length) {
      const firstChar = selector.charCodeAt(selectorIndex);
      switch (firstChar) {
        case CharCode.Space:
        case CharCode.Tab:
        case CharCode.NewLine:
        case CharCode.FormFeed:
        case CharCode.CarriageReturn:
          if (tokens.length === 0 || tokens[0].type !== SelectorType.Descendant) {
            ensureNotTraversal();
            tokens.push({ type: SelectorType.Descendant });
          }
          stripWhitespace(1);
          break;
        case CharCode.GreaterThan:
          addTraversal(SelectorType.Child);
          stripWhitespace(1);
          break;
        case CharCode.LessThan:
          addTraversal(SelectorType.Parent);
          stripWhitespace(1);
          break;
        case CharCode.Tilde:
          addTraversal(SelectorType.Sibling);
          stripWhitespace(1);
          break;
        case CharCode.Plus:
          addTraversal(SelectorType.Adjacent);
          stripWhitespace(1);
          break;
        case CharCode.Period:
          addSpecialAttribute("class", AttributeAction.Element);
          break;
        case CharCode.Hash:
          addSpecialAttribute("id", AttributeAction.Equals);
          break;
        case CharCode.LeftSquareBracket: {
          stripWhitespace(1);
          let name;
          let namespace = null;
          if (selector.charCodeAt(selectorIndex) === CharCode.Pipe) name = getName2(1);
          else if (selector.startsWith("*|", selectorIndex)) {
            namespace = "*";
            name = getName2(2);
          } else {
            name = getName2(0);
            if (selector.charCodeAt(selectorIndex) === CharCode.Pipe && selector.charCodeAt(selectorIndex + 1) !== CharCode.Equal) {
              namespace = name;
              name = getName2(1);
            }
          }
          while (selector.charCodeAt(selectorIndex) === CharCode.Colon) name += `:${getName2(1)}`;
          stripWhitespace(0);
          let action = AttributeAction.Exists;
          const possibleAction = actionTypes.get(selector.charCodeAt(selectorIndex));
          if (possibleAction) {
            action = possibleAction;
            if (selector.charCodeAt(selectorIndex + 1) !== CharCode.Equal) throw new Error("Expected `=`");
            stripWhitespace(2);
          } else if (selector.charCodeAt(selectorIndex) === CharCode.Equal) {
            action = AttributeAction.Equals;
            stripWhitespace(1);
          }
          let value = "";
          let ignoreCase = null;
          if (action !== "exists") {
            if (isQuote(selector.charCodeAt(selectorIndex))) {
              const quote = selector.charCodeAt(selectorIndex);
              selectorIndex += 1;
              const sectionStart = selectorIndex;
              while (selectorIndex < selector.length && selector.charCodeAt(selectorIndex) !== quote) selectorIndex += selector.charCodeAt(selectorIndex) === CharCode.BackSlash ? 2 : 1;
              if (selector.charCodeAt(selectorIndex) !== quote) throw new Error("Attribute value didn't end");
              value = unescapeCSS(selector.slice(sectionStart, selectorIndex));
              selectorIndex += 1;
            } else {
              const valueStart = selectorIndex;
              while (selectorIndex < selector.length && !isWhitespace(selector.charCodeAt(selectorIndex)) && selector.charCodeAt(selectorIndex) !== CharCode.RightSquareBracket) selectorIndex += selector.charCodeAt(selectorIndex) === CharCode.BackSlash ? 2 : 1;
              value = unescapeCSS(selector.slice(valueStart, selectorIndex));
            }
            stripWhitespace(0);
            switch (selector.charCodeAt(selectorIndex) | 32) {
              case CharCode.LowerI:
                ignoreCase = true;
                stripWhitespace(1);
                break;
              case CharCode.LowerS:
                ignoreCase = false;
                stripWhitespace(1);
            }
          }
          if (selector.charCodeAt(selectorIndex) !== CharCode.RightSquareBracket) throw new Error("Attribute selector didn't terminate");
          selectorIndex += 1;
          const attributeSelector = {
            type: SelectorType.Attribute,
            name,
            action,
            value,
            namespace,
            ignoreCase
          };
          tokens.push(attributeSelector);
          break;
        }
        case CharCode.Colon: {
          if (selector.charCodeAt(selectorIndex + 1) === CharCode.Colon) {
            tokens.push({
              type: SelectorType.PseudoElement,
              name: getName2(2).toLowerCase(),
              data: selector.charCodeAt(selectorIndex) === CharCode.LeftParenthesis ? readValueWithParenthesis() : null
            });
            break;
          }
          const name = getName2(1).toLowerCase();
          if (pseudosToPseudoElements.has(name)) {
            tokens.push({
              type: SelectorType.PseudoElement,
              name,
              data: null
            });
            break;
          }
          let data = null;
          if (selector.charCodeAt(selectorIndex) === CharCode.LeftParenthesis) {
            if (unpackPseudos.has(name)) {
              if (isQuote(selector.charCodeAt(selectorIndex + 1))) throw new Error(`Pseudo-selector ${name} cannot be quoted`);
              data = [];
              stripWhitespace(1);
              if (selectorIndex === selector.length) throw new Error(`Missing closing parenthesis in :${name} (${selector})`);
            } else {
              data = readValueWithParenthesis();
              if (stripQuotesFromPseudos.has(name)) {
                const quot = data.charCodeAt(0);
                if (quot === data.charCodeAt(data.length - 1) && isQuote(quot)) data = data.slice(1, -1);
              }
              data = unescapeCSS(data);
            }
          }
          tokens.push({
            type: SelectorType.Pseudo,
            name,
            data
          });
          if (Array.isArray(data)) {
            stack.push({
              subselects: subselects2,
              tokens,
              name
            });
            subselects2 = data;
            tokens = [];
          }
          break;
        }
        case CharCode.Comma:
          finalizeSubselector();
          tokens = [];
          stripWhitespace(1);
          break;
        default: {
          if (selector.startsWith("/*", selectorIndex)) {
            const endIndex = selector.indexOf("*/", selectorIndex + 2);
            if (endIndex === -1) throw new Error("Comment was not terminated");
            selectorIndex = endIndex + 2;
            if (tokens.length === 0) stripWhitespace(0);
            break;
          }
          let namespace = null;
          let name;
          if (firstChar === CharCode.Asterisk) {
            selectorIndex += 1;
            name = "*";
          } else if (firstChar === CharCode.Pipe) {
            name = "";
            if (selector.charCodeAt(selectorIndex + 1) === CharCode.Pipe) {
              addTraversal(SelectorType.ColumnCombinator);
              stripWhitespace(2);
              break;
            }
          } else if (reName.test(selector.slice(selectorIndex))) name = getName2(0);
          else if (stack.length > 0 && firstChar === CharCode.RightParenthesis) {
            finalizeSubselector();
            ({ subselects: subselects2, tokens } = stack[stack.length - 1]);
            stack.pop();
            selectorIndex += 1;
            break;
          } else break loop;
          if (selector.charCodeAt(selectorIndex) === CharCode.Pipe && selector.charCodeAt(selectorIndex + 1) !== CharCode.Pipe) {
            namespace = name;
            if (selector.charCodeAt(selectorIndex + 1) === CharCode.Asterisk) {
              name = "*";
              selectorIndex += 2;
            } else name = getName2(1);
          }
          tokens.push(name === "*" ? {
            type: SelectorType.Universal,
            namespace
          } : {
            type: SelectorType.Tag,
            name,
            namespace
          });
        }
      }
    }
    finalizeSubselector();
    if (stack.length > 0) throw new Error(`Missing closing parenthesis in :${stack[stack.length - 1].name} (${selector})`);
    return selectorIndex;
  }
  var ElementType$1;
  (function(ElementType2) {
    ElementType2["Root"] = "root";
    ElementType2["Text"] = "text";
    ElementType2["Directive"] = "directive";
    ElementType2["Comment"] = "comment";
    ElementType2["Script"] = "script";
    ElementType2["Style"] = "style";
    ElementType2["Tag"] = "tag";
    ElementType2["CDATA"] = "cdata";
    ElementType2["Doctype"] = "doctype";
  })(ElementType$1 || (ElementType$1 = {}));
  function isTag$2(element) {
    return element.type === ElementType$1.Tag || element.type === ElementType$1.Script || element.type === ElementType$1.Style;
  }
  ElementType$1.Root;
  ElementType$1.Text;
  ElementType$1.Directive;
  ElementType$1.Comment;
  ElementType$1.Script;
  ElementType$1.Style;
  ElementType$1.Tag;
  ElementType$1.CDATA;
  ElementType$1.Doctype;
  function ownKeys(e, r) {
    var t = Object.keys(e);
    if (Object.getOwnPropertySymbols) {
      var o = Object.getOwnPropertySymbols(e);
      r && (o = o.filter(function(r2) {
        return Object.getOwnPropertyDescriptor(e, r2).enumerable;
      })), t.push.apply(t, o);
    }
    return t;
  }
  function _objectSpread2(e) {
    for (var r = 1; r < arguments.length; r++) {
      var t = null != arguments[r] ? arguments[r] : {};
      r % 2 ? ownKeys(Object(t), true).forEach(function(r2) {
        _defineProperty(e, r2, t[r2]);
      }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(e, Object.getOwnPropertyDescriptors(t)) : ownKeys(Object(t)).forEach(function(r2) {
        Object.defineProperty(e, r2, Object.getOwnPropertyDescriptor(t, r2));
      });
    }
    return e;
  }
  function isTag$1(node) {
    return isTag$2(node);
  }
  function isCDATA(node) {
    return node.type === ElementType$1.CDATA;
  }
  function isText(node) {
    return node.type === ElementType$1.Text;
  }
  function isComment(node) {
    return node.type === ElementType$1.Comment;
  }
  function hasChildren(node) {
    return Object.hasOwn(node, "children");
  }
  function filter(isMatch, node, shouldRecurse = true, limit = Number.POSITIVE_INFINITY) {
    return find(isMatch, Array.isArray(node) ? node : [node], shouldRecurse, limit);
  }
  function find(isMatch, nodes, shouldRecurse, limit) {
    const result = [];
    if (limit <= 0) return result;
    if (!shouldRecurse) {
      const searchedNodes = Array.isArray(nodes) ? nodes : [nodes];
      for (let index = 0; index < searchedNodes.length; index++) {
        const node = searchedNodes[index];
        if (!isMatch(node)) continue;
        result.push(node);
        if (--limit <= 0) break;
      }
      return result;
    }
    const nodeStack = [Array.isArray(nodes) ? nodes : [nodes]];
    const indexStack = [0];
    while (true) {
      const top = nodeStack.length - 1;
      if (indexStack[top] >= nodeStack[top].length) {
        if (indexStack.length === 1) return result;
        nodeStack.pop();
        indexStack.pop();
        continue;
      }
      const element = nodeStack[top][indexStack[top]++];
      if (isMatch(element)) {
        result.push(element);
        if (--limit <= 0) return result;
      }
      if (hasChildren(element) && element.children.length > 0) {
        indexStack.push(0);
        nodeStack.push(element.children);
      }
    }
  }
  function findOne$2(isMatch, nodes, shouldRecurse = true) {
    const searchedNodes = Array.isArray(nodes) ? nodes : [nodes];
    for (const node of searchedNodes) {
      if (isTag$1(node) && isMatch(node)) return node;
      if (!(shouldRecurse && hasChildren(node))) continue;
      const { children } = node;
      if (children.length > 0) {
        const found = findOneNested(isMatch, children, 1);
        if (found) return found;
      }
    }
    return null;
  }
  function findOneNested(isMatch, nodes, depth) {
    if (depth > 256) {
      const root = nodes[Symbol.iterator]();
      const stack = [{
        iterator: root,
        next: root.next
      }];
      let found = null;
      let failure;
      try {
        while (stack.length > 0) {
          const list = stack.pop();
          const next = Reflect.apply(list.next, list.iterator, []);
          if (next.done) continue;
          const node = next.value;
          stack.push(list);
          if (isTag$1(node) && isMatch(node)) {
            found = node;
            break;
          }
          if (!hasChildren(node)) continue;
          const { children } = node;
          if (children.length > 0) {
            const iterator = children[Symbol.iterator]();
            stack.push({
              iterator,
              next: iterator.next
            });
          }
        }
      } catch (error) {
        failure = { error };
      }
      while (stack.length > 0) try {
        var _stack$pop, _stack$pop$iterator, _stack$pop$iterator$r;
        (_stack$pop = stack.pop()) === null || _stack$pop === void 0 || (_stack$pop$iterator$r = (_stack$pop$iterator = _stack$pop.iterator).return) === null || _stack$pop$iterator$r === void 0 || _stack$pop$iterator$r.call(_stack$pop$iterator);
      } catch (error) {
        var _failure;
        (_failure = failure) !== null && _failure !== void 0 || (failure = { error });
      }
      if (failure) throw failure.error;
      return found;
    }
    for (const node of nodes) {
      if (isTag$1(node) && isMatch(node)) return node;
      if (!hasChildren(node)) continue;
      const { children } = node;
      if (children.length > 0) {
        const found = findOneNested(isMatch, children, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }
  function existsOne$1(isMatch, nodes) {
    return findOne$2(isMatch, nodes) !== null;
  }
  function findAll$2(isMatch, nodes) {
    const result = [];
    const nodeStack = [Array.isArray(nodes) ? nodes : [nodes]];
    const indexStack = [0];
    while (true) {
      const top = nodeStack.length - 1;
      if (indexStack[top] >= nodeStack[top].length) {
        if (nodeStack.length === 1) return result;
        nodeStack.pop();
        indexStack.pop();
        continue;
      }
      const element = nodeStack[top][indexStack[top]++];
      if (isTag$1(element) && isMatch(element)) result.push(element);
      if (hasChildren(element) && element.children.length > 0) {
        indexStack.push(0);
        nodeStack.push(element.children);
      }
    }
  }
  function getChildren$1(element) {
    return hasChildren(element) ? element.children : [];
  }
  function getParent$1(element) {
    return element.parent || null;
  }
  function getSiblings$1(element) {
    const parent = getParent$1(element);
    if (parent != null) return getChildren$1(parent);
    const siblings = [element];
    let { prev, next } = element;
    while (prev != null) {
      siblings.push(prev);
      ({ prev } = prev);
    }
    if (siblings.length > 1) siblings.reverse();
    while (next != null) {
      siblings.push(next);
      ({ next } = next);
    }
    return siblings;
  }
  function getAttributeValue$1(element, name) {
    const { attribs } = element;
    return attribs != null && Object.hasOwn(attribs, name) ? attribs[name] : void 0;
  }
  function hasAttrib$1(element, name) {
    const { attribs } = element;
    return attribs != null && Object.hasOwn(attribs, name) && attribs[name] != null;
  }
  function getName$1(element) {
    return element.name;
  }
  function nextElementSibling(element) {
    let { next } = element;
    while (next !== null && !isTag$1(next)) ({ next } = next);
    return next;
  }
  function prevElementSibling(element) {
    let { prev } = element;
    while (prev !== null && !isTag$1(prev)) ({ prev } = prev);
    return prev;
  }
  var Checks = {
    tag_name(name) {
      if (typeof name === "function") return (element) => isTag$1(element) && name(element.name);
      if (name === "*") return isTag$1;
      return (element) => isTag$1(element) && element.name === name;
    },
    tag_type(type) {
      if (typeof type === "function") return (element) => type(element.type);
      return (element) => element.type === type;
    },
    tag_contains(data) {
      if (typeof data === "function") return (element) => isText(element) && data(element.data);
      return (element) => isText(element) && element.data === data;
    }
  };
  function getAttribCheck(attrib, value) {
    if (typeof value === "function") return (element) => isTag$1(element) && value(getAttributeValue$1(element, attrib));
    return (element) => isTag$1(element) && getAttributeValue$1(element, attrib) === value;
  }
  function combineFuncs(isFirstMatch, isSecondMatch) {
    return (element) => isFirstMatch(element) || isSecondMatch(element);
  }
  function compileTest(options) {
    const funcs = Object.entries(options).map(([key, value]) => Object.hasOwn(Checks, key) ? Checks[key](value) : getAttribCheck(key, value));
    return funcs.length === 0 ? null : funcs.reduce(combineFuncs);
  }
  function testElement(options, node) {
    const test = compileTest(options);
    return test ? test(node) : true;
  }
  function getElements(options, nodes, shouldRecurse, limit = Number.POSITIVE_INFINITY) {
    const test = compileTest(options);
    return test ? filter(test, nodes, shouldRecurse, limit) : [];
  }
  function getElementById(id, nodes, shouldRecurse = true) {
    if (!Array.isArray(nodes)) nodes = [nodes];
    return findOne$2(getAttribCheck("id", id), nodes, shouldRecurse);
  }
  function getElementsByTagName(tagName, nodes, shouldRecurse = true, limit = Number.POSITIVE_INFINITY) {
    return filter(Checks["tag_name"](tagName), nodes, shouldRecurse, limit);
  }
  function getElementsByClassName(className, nodes, shouldRecurse = true, limit = Number.POSITIVE_INFINITY) {
    return filter(getAttribCheck("class", className), nodes, shouldRecurse, limit);
  }
  function getElementsByTagType(type, nodes, shouldRecurse = true, limit = Number.POSITIVE_INFINITY) {
    return filter(Checks["tag_type"](type), nodes, shouldRecurse, limit);
  }
  var ElementType;
  (function(ElementType2) {
    ElementType2["Root"] = "root";
    ElementType2["Text"] = "text";
    ElementType2["Directive"] = "directive";
    ElementType2["Comment"] = "comment";
    ElementType2["Script"] = "script";
    ElementType2["Style"] = "style";
    ElementType2["Tag"] = "tag";
    ElementType2["CDATA"] = "cdata";
    ElementType2["Doctype"] = "doctype";
  })(ElementType || (ElementType = {}));
  var Root = ElementType.Root;
  var Text = ElementType.Text;
  var Directive = ElementType.Directive;
  var Comment = ElementType.Comment;
  var Script = ElementType.Script;
  var Style = ElementType.Style;
  var Tag = ElementType.Tag;
  var CDATA = ElementType.CDATA;
  ElementType.Doctype;
  var c1 = [
    8364,
    0,
    8218,
    402,
    8222,
    8230,
    8224,
    8225,
    710,
    8240,
    352,
    8249,
    338,
    0,
    381,
    0,
    0,
    8216,
    8217,
    8220,
    8221,
    8226,
    8211,
    8212,
    732,
    8482,
    353,
    8250,
    339,
    0,
    382,
    376
  ];
  function isInvalidCodePoint(codePoint) {
    return codePoint === 0 || codePoint >= 55296 && codePoint <= 57343 || codePoint > 1114111;
  }
  function replaceCodePoint(codePoint) {
    if (isInvalidCodePoint(codePoint)) return 65533;
    if (codePoint >= 128 && codePoint <= 159) return c1[codePoint - 128] || codePoint;
    return codePoint;
  }
  function codePointToString(codePoint) {
    return codePoint - 1 >>> 0 < 127 || codePoint - 160 >>> 0 < 55136 ? String.fromCharCode(codePoint) : String.fromCodePoint(replaceCodePoint(codePoint));
  }
  var htmlDecodeData = ["Q=\xA8`p0AEligMPacutebrevecircyfrgravelphamacrndogonpfpplyFunctionringscrsigntildeumlBackslashrvwedcyecausernoullistafropfrevescrumpeqCHcyOPYacutepitalDifferentialDyleyscaronedilirconintdotedillanterDotfrhiircleDotMinusPlusTimeslockwiseContourIntegralseCurlyDoubleQuoteQuoteolonengruentinttourIntegralpfroductunterClockwiseContourIntegralrossscrupCapDDotrahdJcyScyZcyaggerrrshvcaronyeltafriacriticalAcuteDotubleAcuteGraveTildemondfferentialDopftDotEqualubleContourIntegralDotwnArrowLeftArrowRightArrowTeeongLeftArrowRightArrowRightArrowRightArrowTeeUpArrowDownArrowVerticalBarwnArrowBarUpArrowBreveLeftRightVectorTeeVectorVectorBarRightTeeVectorVectorBarTeeArrowarrowscrtrokENGTHacutecaronircydotfrgravelementmacrptySmallSquareVerySmallSquareogonpfpsilonqualTildeilibriumscrimtaumlxistsponentialEFcyfrilledSmallSquareVerySmallSquareopfrAlluriertrfscrGJcyTammadbrevecedilircydotfrgopfreaterEqualLessFullEqualGreaterLessSlantEqualTildescrtHARDcyacektcircfrilbertSpaceopfrizontalLinescrtrokumpDownHumpEqualIEcyJligOcyacutecircydotfrgravemacrginaryIpliesntegralrsectionvisibleCommaTimesogonpftascrtildeukcymlJcircyfropfscrercyukcyKHcyJcyappacedilyfropfscrLJcyTacutembdangplacetrfrrcaronedilyeftAngleBracketrrowBarRightArrowCeilingDoubleBracketwnTeeVectorVectorBarFloorRightArrowVectorTeeArrowVectorriangleBarEqualUpDownVectorTeeVectorVectorBarVectorBararrowrightarrowssEqualGreaterFullEqualGreaterLessSlantEqualTildefrleftarrowmidotongLeftArrowRightArrowRightArrowleftarrowrightarrowrightarrowpfwerLeftArrowRightArrowscrhtroktMapcyediumSpacellintrffrinusPlusopfscruNJcyacutecaronedilyegativeMediumSpaceThickSpacenSpaceVeryThinSpacestedGreaterGreaterLessLesswLinefroBreaknBreakingSpacepftCongruentupCapDoubleVerticalBarElementqualTildexistsGreaterEqualFullEqualGreaterLessSlantEqualTildeHumpDownHumpEqualLeftTriangleBarEqualssEqualGreaterLessSlantEqualTildeNestedGreaterGreaterLessLessPrecedesEqualSlantEqualReverseElementightTriangleBarEqualSquareSubsetEqualpersetEqualubsetEqualcceedsEqualSlantEqualTildepersetEqualTildeEqualFullEqualTildeVerticalBarscrtildeuOEligacutecircydblacfrgravemacregaicronopfpenCurlyDoubleQuoteQuoterscrlashtildemesumlverBarraceketParenthesisPartialDcyfrhiilusMinusoincareplanepfrecedesEqualSlantEqualTildeimeoductportionalscriQUOTfropfscrRBarrEGacutengrrtlcaronedilyeverseElementquilibriumUpEquilibriumfrhoightAngleBracketrrowBarLeftArrowCeilingDoubleBracketwnTeeVectorVectorBarFloorTeeArrowVectorriangleBarEqualUpDownVectorTeeVectorVectorBarVectorBararrowopfundImpliesrightarrowscrhuleDelayedSHCHcycyOFTcyacutecaronedilircyfrhortDownArrowLeftArrowRightArrowUpArrowigmamallCircleopfqrtuareIntersectionSubsetEqualpersetEqualUnionscrtarubsetEqualcceedsEqualSlantEqualTildehThatmpersetEqualsetTHORNRADESHcycyabucaronedilyfrhereforetaickSpacenSpaceildeEqualFullEqualTildeopfripleDotscrtrokUacuterrocirbrcyevecircydblacfrgravemacrnderBarraceketParenthesisionPlusogonpfpArrowBarDownArrowDownArrowEquilibriumTeeArrowarrowdownarrowperLeftArrowRightArrowsilonringscrtildeumlVDashbarcydashleerbarticalBarLineSeparatorTildeyThinSpacefropfscrvdashWcircedgefropfscrXfriopfscrYAcyIcyUcyacutecircyfropfscrumlZHcyacutecaronydoteroWidthSpacetafropfscraacutebrevecEdircuteyeligfrgravelefsymphphamacrlgpndanddslopevgelemsdaabcdefghrtvbdsphtzarrogonpfpEacireidosproxeqringscrtympeqtildeumlwconintintbNotackcongepsilonprimesimeqrveewedgebrktbrkcongydquoecausemptyvpsirnoutahweenfrigcapircupodotplustimessqcuptartriangledownupuplusveewedgekarowlacklozengesquaretriangledownleftrightnkk12434ocknequivotopfttomwtiexDLRlrHDUduULRlrVHLRhlrboxdLRlrhDUduminusplustimesuLRlrvHLRhlrprimerevevbarscremiimeolbhsubulletmpEeqcacutepandbrcupcapupdotsretoncapsronedilircupssmdotedilmptyvnterdotfrhcyeckmarkiirEceqlearrowleftrightdRSastcircdashefnintmidscirlubsuitoloneqmmatpfnlementxesngdotintpfrodysrrarrossscrubepetdotudarrlreprsclarrppbrcapcapupdotorsrarrmlyeqprecsuccveewedgerenvearrowleftrightveewedwconintintylctydArrHaraggerlethrrshvbkarowlaccaronydaggerrrotseqegltamptyvfishtrharlriamondsuitsegammasinvideontimesonxjcylcornropollarpfteqdotminusplussquareublebarwedgewnarrowdownarrowsharpoonleftrightrbkarowcornropscryoltroktdotrifuarrharwanglezcyigrarreDDototacutestercaronircolonydotefDotrgravesdotlinterslsdotmacrptysetvsp134ngspogonpfparsllussilonvqcircolonsimlantgtrlessualsestivDDvparslrDotarrscrdotimtahumlroxclistpectationonentialefallingdotseqcyemalefiligligligriligjliglatligtnsnofopfrallkvpartintrac123456823534584556878slownscrgElacutemmadpbrevecircydotelqqslantsccdotollesfrggimeljcylEajnEapproxeqqsimopfravescrimeltccirdotlParquestrapproxrrdoteqlessqlesslesssimvertneqqnEhArrairsplfmiltrdcyrcirwbarcirceartsuitlliprconfrksearowwarowoarrmthtokleftarrowrightarrowpfrbarscrlashtrokybullpheniacutecircyecyxclffrgraveiiintntnfinotajligmacrgelinepartthofpedncarefintieodottcalegersrcallarhkprodocygonpftaprodquestscrinEdotsvvtildeukcymljcircyfrmathopfscrercyukcykappavcedilyfrgreenhcyjcyopfscrlAarrrrtailBarrEgHaracuteemptyvgranmbdangdlepquorrbfsfshklpplsimtltailesbarrbrkracekkeslducaronedililubydcaquorrdharusharsheftarrowtailharpoondownupleftarrowsrightarrowsharpoonssquigarrowthreetimesgqqslantsccdotorgessapproxdoteqgtrqgtrgtrsimfishtloorrgEhardulblkjcylarrcornerhardtrimidotoustachenEapproxeqqsimoangrrbrkngleftarrowrightarrowmapstorightarrowoparrowleftrightparflustimeswastbarzengefparltrarrcornerhardmtrisaquocrhimegqbuortroktccirdothreeimeslarrquestrPariefurdsharuharvertneqqnEmDDotacrletesepstodownleftuprkercommaydasheasuredanglefrhoicrodastcirdotnusbdulcpdrnplusodelspfpscrtposultimapmapnGgtvLeftarrowrightarrowltvRightarrowVDashdashablacutengpEidosproxturalsbspumpecapronedilongdotupydasheArrarhkrowdotquivsearimxistsfrgEeqqslantssimtrhArrarrparisdvjcylArrEarrdreftarrowrightarrowqqslantsssimtriemidopftinEdotvabcnivabcparallelsltolintrcueeceqrArrarrcwightarrowtriesccueerhortmidparallelimeqmidparqsubepeubEeseteqqcceqpEeseteqqtglildelgrianglelefteqrightequmerospvDashHarrapdashgetinfinlArretrierArrtriesimwArrarhkrownearoSacutestcircydashblacivotsoldeligfcirrgonravethbarmintlarrcirrossinetmacregaicrondnusopfparerplusrarrderoffmigoforslopevscrlasholtildemesasumlvbarparallelsimltcyercntiodmilptenkfrhivmmatoneitchforkvlanckhkvusacirbcirdouemnsimtwomointintpfundrEapcueecapproxcurlyeqeqnapproxeqqsimsimimesnEapsimodfalarlinesurfptosimurelscriuncspqfrintopfprimescruaternionsintesteqotrAarrrrtailBarrHaraceutedicemptyvngdelequorrapbfscfshklpplsimtlwtailionalsbarrbrkracekkeslducaronedililubydcaldharquorshealinepartsctgfishtloorrhardulovightarrowtailharpoondownupleftarrowsharpoonsrightarrowssquigarrowthreetimesngsingdotseqlarrharmmoustachenmidoangrrbrkparflustimespargtpolintrarrsaquocrhqbuorthreeimesriefltriuluharxsacutebquocEaproncueedilircnEapsimpolintsimydotbeeArrarhkrowctmiswartminusnxtfrownharpchcyyortmidparallelyigmafvmdoteqgElEneplusrarrlarrmallsetminusshpeparslidletesoftcylbarpfpadesuitrqcapsupssubeseteqpesetequareffrarrscretmnmiletarftarfraightepsilonphinsubEdotedotmultnEeplusrarrseteqqneqqimubpccapproxcurlyeqeqnapproxeqqsimsimmngp123EdotsubedothsolublarrmultnEeplusseteqqneqqimubpwArrarhkrownwarzligtargetubrkcaronedilydotelrecfrhere4foretasymvickapproxsimnspkapsimornildemesbardntoeapbotcirforksaprimeradeiangledownlefteqqrighteqdoteminusplussbtimepeziumscryhcytrokwixtoheadleftarrowrightarrowuArrHaracuterrbrcyevecircydarrblacharfishtrgraveharlrblklcornerroptrimacrlogonpfparrowdownarrowharpoonleftrightlussihlonuparrowsrcornerropingtriscrtdotilderifuarrmlwanglevArrBarvDashangrtrepsilonkappanothingphiiroptorhosigmaubsetneqqpsetneqqthetariangleleftrightcydasheebareqlliprbartfrltrinsubpopfproprtriscrubnEepnEezigzagwcircedbargeqierpfropfpreathscrxcapircupdtrifrhArrarrilArrarrmapnisodotpflustimerArrarrscrqcupuplustriveewedgeyacuteycircyenfricyopfscrucymlzacutecaronydoteetrftafrhcyigrarropfscrwjnjC(D%D($(D'%$$ED($'$'$%$'%E$/D'$F%'D(D&#,%%&&$%$)%+%%$E$F$'$&$(#'D&$(%$&4%($(E'%&%($&$)%*$%$%$+)()')($:&5-($'($%*&&&/%%&)%@$'$F$%&&#%%)$&$&$&$(%%%&$(%$$%&%$E$2.&0,.(.(&'%.$F%$&&&(%6)&+*),---&*/1---)-.&)*+,).%*,&,*'('2+,+)1&'1,)2&'&*('($F%'#&D%D($(E&%$$&$ED($)$'%1(2$'%E$)$'((&+$&%%$%D&$(%-#&$E$3)2$F%'%+$&#'D$$'($$($(%&%$$&$E$$$F$./'*,***'*-*($F$$#)$'%$$'$%$.$&%/$&%'$.'(#'$'$&D(D'%$$&$%D($$%&&*%($%&('+%/,($'%E%%$&$($'E%#(%$$E$F$F%'$'#'$&$'$(%$$E$F$F#'D$$(%'%%%+%%$(%'%$$2(',&,-'*'0).+)1&'('-,)'&*(*)(*/&/('/),))/&')-&'('-%1','*'''-'($E$$%+$($/+-'-',+-'-%E%/(-$&%$%'$$#&$%$-%*$E$+$F$&$$#'$($(%'%$$5+-.)+0%5)+%($E$)%1%%%$&,'(&4&*''+H'(&*-(-L-J-'-M-(&O*H&/2F2((%*(***G*M*(&W,K&+.H.-&1'/3F3(&O2(.I4('H,(().H.-.H(I.(&(+(+,+(&.$FD($$#(D(D'%$$($ED($'%&%($F$6,($$$FE'D(&&D&$)('+&'.#+$%$E$%$$$+$/%%$$%)+(+-+(%&%(&*-%$F%$C'$E$&$F#(D%$(%%%%'%$(%'%$$$%/+-*0$%$%$3)'-&-,(*(0*.,)2&(((&+(+))*0&0((/*,*)0&().&(($&%-$-$&%$$-#)%%$($($$%'%'%&%$$E$0(,(-(*$'$-$F$&%')/))/(+)1()($F$&$%&&)(%)+(+-+(&(%$%$&(+(&&C($'$'%%$%%$$(%'%$$E$+&%%K&)$'(((,(($F$+$F%'C)%%''$'&&D'%$$($ED($'$*)',&(.%&('$'%E$)*&*,%,%.%&((%(%,%/(-%%'&$'$F$(D&#($&$%$'($$%%'&$'*+'+,+(&-$E$F$F$(#($'$E$F$F#F$$$F$F#'$&$&D($'%$$E$F$F$&#'$($(%$$&$0%%$%$&$FC)$($$%D%$E&E&%$D'$$%DD($)&%%&$'&%E$$%&&&$&(&$%$&$&%&&)%*$*$*$*$*$*$*$&%(%*$&&'$&'$'%E$$%$%'%$%%%%%')%D'$F%$%&(%D(D&$*%&#'$*'*'('&*%%'&&)%$&''$'%$$'$()$%(%&%'%%&$&'$E$('&'%&''''(&('&&/.%&(&&&($($.()(+0'0'0(&%%&'$&%%&$E&G%%$F%$&&%'%&'$'$'$&$'$'$'$'$&%'$'$'$&$'$'$'$'$'$'$&&&%'$'$'$&$'$'$'$'$&(&'&(&%'$'$'$&$'$'$'$'$'$'$$($'E'$F%&%%'$%%'$''$&'%%%'$'$($#)%$&&&(&&'%&&&D%&&%$'&&E'%&%&(%$&D'%(E%'($E$&%&('%$$%&$&$'%'..()%*$*&*'*'&$&(&&&'$'(&$'($)$%&($&$'%'))&%%'&&&%E&&F$'%$'%&$F%%'$&$'$$'$))$%&&%%')$%$&(&&'%&&&%&D%')$&+*'(&((F&&.-(%&%&$*%&$(#'$&$(%'%%%%'$$)%&$(%$$$%(&%%(D%%&%($(%D$''$$&'&*''$%$%(%&%$F&)*&&$&$(&&$(%E%$&%(&&(&'&)%/%*'-'..($*%'&&$F&$%%%'$'%%'$$'%&$)$&%)#(%%D(%'$(%%G$%'%$$&$$$'%D$$E'%$&&$$%)%$%$&&$'%&(&($%%'%($$%%%$'%E$&'%%&%%'&'$$(&'%&&**'%'&&&%(%%)$'%&$&%&%%$%E$D&%%$&%&%,&,#0$%$($(%&&&%D$'$G$&%&%&$&$F%'&$'$$*D(($H$($($($'%($G%($($'%'%($'%&%%&$F#%%$$(%&($%$$($'%$$&$$%$%$&$&(%$&%&&)$*$&D'%$E$$%$$'$&$$%$%$%$$%%%''%$&$'$%&$F$'$&%%'$'$D$%%&%%&%'%(%*'%&&&)((&'&&$K%E#'$(%%%'%'&$'&'$$&$'$()&%'%'$E$*&($'%'%.'-%E%'$F%'%'$(%'C)$$E&%$$&E&$%%DD($$%'&%%'%&$'$'&%''''&%%%%&$$%'%&(&%'%$&&&(''&(&'$&%&%E%%$'D($F%%'$'&'$($'$$$%'$'E%#(%$$E$'$F$F%'$'#(($$(%$$E$($&$&$F$F#(%%%'$'$$%$$&$(%)%'%'%%'$'%%$E&%%'$(%'%'%'%'%'&'%%$&&&$'D$'%&%'($&%'&)$$(%'&%%%%$$&%&($%(&(%%$$%*,''..%'-'-1$,+,-'-%$%$&$&(%$&%&&)$*$&D'%&*'&'()''&'&$(%'%D$$%$$''$($%&$&$$%&%)%'%&$(%')'$%%%''%$&$'$%&$'&%%&%.+-')'-%.,(%&&D&&%(%'&&%$&'&$$&'%$'%)%&($%$%&$(%E%$%%'$'$%%&%($%'D$%%&%%&%'%'%'%(%'&$'$'$$*&'$K%E#(D&%%&$'&%$&&)')')%%'$(%$$'$/$E$%D'%$&&&&F&%&($($)$$&%%$($(%E$$$F%'$$%)%&#F%D&D$,(-%D%D&D$-$(%'$'%'%E%$&D&E&%&'%&(%*$D&%F(D$&&&%'%&(F%%%$$'$$%&%''$(%%F%'%'&E%')$$E$E%$&$'D'H&D%&%$&$$'%&%&$$%$&$%$$&$'%D%&%%%$&*(-&$'D'H&D'$%&%$&%($$&$FE$&%(D(F(%)$)$&%(%)$)$$&'('E'D%(%$&&&D'$(E$'%&(D(D%,%&($$%&&&D&D%*)+%%'$($%&%&%((%%%'D'$'F*%,D&%(E&$'D'$'F*%,D$&E'%%%.0%,(1%$$%$&&&%$(%'%E%'%E&D%(%'&D&D'F%'&G%F$'%''$(%%'#%D(%%$&G$%$$'%'%%%%%'$'$'%D$&E'%$$'%$$&$'%&&'%&%$$'%&%(&$&&$F$&%&%&$$%&%$&%(%F$F$%'%%%(%$$&E'%%D(&&)%D&$'#&F$''&&'$&$$%$(&&&&&$&'$E$%&$%'%&$$%*%$$()$'%%%'''$'&'%($'$G%'&'&$$$*%EE&$$%$%%%&%$&$')'*'%'*(&(&'&%&($%%&%&&%%&(''''&$'%%&%'$F%$$(#F$&$F$($F$-'&%&(%E%#(%%%'$'$&$F&&%&%)%%'$'$'%E&%%'%'$(%'$'%'%'%'%'&'%'$%'&%('$'%&%'($&%'&)$$(%'&%%%%$$&%(%&($%%$&'&'''$%%E$$(%'%D$''$($%$&$$,-'(./%(-,+(.(-(-%%%-$'%&%$$()'$'$'&%%&%&&D&&%($&'%%)$'$(%E%$%%&%($$(%'%%'$'$''$)$$#)$'$$%$%%&&%&%$&&%&%%&%&&%)%&%$$&'$'$$'%''$(%E%%%%'%)'$%%$E&&$'%'&$%)(+E$$'($($%$&&&$'$&$'$&$'$&%&'&'$'$/&&%)%%&%%$&$'D$(%$&$'%%E$()&&$$'(D&%(D%&($(&+%'$($(&+%%$&&($&$$'$F%'%'%'$&'$%0+&&%$%&$&&&$'&&'&%'$&'&'&&)%+$)&,$'%'%($%%')'*'%'*(&(&'&%$%%%$F$F$F$&$&&'&&$'&&'(%&'&'&%'$&'&&)%+$)&,$'%'%($$'%''$(%%'D'#)%$$&$(%'%$$&$($E$(('&%(&($%,(&&&%&&&E&$'E&($)%($%%$&%$&&&&&D'&%%$($'%)+'+'/%+$+(0%&&&$&(&'&%&'%)$F&$%&%'$'%1*-#'$&D(%%$'&&D'%$$'%'%&$(%DD($''$%&$()%&&%&$'E$$'%E$)%,%.,(%&%%'$'&%+$()%&&%&%&$F$'%'%%'$$'E%$)#'$&'$$'$(%+&(&*&&'$'(&$'%&('K/D(J/D&('..($%$'$%&&&%%'%'&$$E$'$G'D$F$'$'$F%G(D&F(D$)#($(&%($%'$E$F$$$$%'$F#'%&%%$'$E$'%&$$$'%&$&$&$'%E&&%'$'%&$F%'$(%&$&$(C)&$$'%$D%$E$&$F$F$&E%#)$(%$$&$(%%$E$&$)$F$F$%%%0@0000H8H40H000047P00P@001000@0B0HP@:H9T8P000LB8d@800@I0<110000QQ8400P10030005940@410020000Q02000@0200000@P0101@8000440400000000808000000000@00000000P`0000000040400@0004<000000000008000030000000000P020T400020@0@00000000000000000000000000P0000000400400000400220080000100000000000000000P000000000000P000000@00402000000000@00000000000000000000040000000000000", '\xC6&\xC1\u0102\xC2\u0410\u{1D504}\xC0\u0391\u0100\u2A53\u0104\u{1D538}\u2061\xC5\u{1D49C}\u2254\xC3\xC4\u2216\u2AE7\u2306\u0411\u2235\u212C\u0392\u{1D505}\u{1D539}\u02D8\u212C\u224E\u0427\xA9\u0106\u22D2\u2145\u212D\u010C\xC7\u0108\u2230\u010A\xB8\xB7\u212D\u03A7\u2299\u2296\u2295\u2297\u2232\u201D\u2019\u2237\u2A74\u2261\u222F\u222E\u2102\u2210\u2233\u2A2F\u{1D49E}\u22D3\u224D\u2145\u2911\u0402\u0405\u040F\u2021\u21A1\u2AE4\u010E\u0414\u2207\u0394\u{1D507}\xB4\u02D9\u02DD`\u02DC\u22C4\u2146\u{1D53B}\xA8\u20DC\u2250\u222F\xA8\u21D3\u21D0\u21D4\u2AE4\u27F8\u27FA\u27F9\u21D2\u22A8\u21D1\u21D5\u2225\u2193\u2913\u21F5\u0311\u2950\u295E\u21BD\u2956\u295F\u21C1\u2957\u22A4\u21A7\u21D3\u{1D49F}\u0110\u014A\xD0\xC9\u011A\xCA\u042D\u0116\u{1D508}\xC8\u2208\u0112\u25FB\u25AB\u0118\u{1D53C}\u0395\u2A75\u2242\u21CC\u2130\u2A73\u0397\xCB\u2203\u2147\u0424\u{1D509}\u25FC\u25AA\u{1D53D}\u2200\u2131\u2131\u0403>\u0393\u03DC\u011E\u0122\u011C\u0413\u0120\u{1D50A}\u22D9\u{1D53E}\u2265\u22DB\u2267\u2AA2\u2277\u2A7E\u2273\u{1D4A2}\u226B\u042A\u02C7^\u0124\u210C\u210B\u210D\u2500\u210B\u0126\u224E\u224F\u0415\u0132\u0401\xCD\xCE\u0418\u0130\u2111\xCC\u2111\u012A\u2148\u21D2\u222C\u222B\u22C2\u2063\u2062\u012E\u{1D540}\u0399\u2110\u0128\u0406\xCF\u0134\u0419\u{1D50D}\u{1D541}\u{1D4A5}\u0408\u0404\u0425\u040C\u039A\u0136\u041A\u{1D50E}\u{1D542}\u{1D4A6}\u0409<\u0139\u039B\u27EA\u2112\u219E\u013D\u013B\u041B\u27E8\u2190\u21E4\u21C6\u2308\u27E6\u2961\u21C3\u2959\u230A\u2194\u294E\u22A3\u21A4\u295A\u22B2\u29CF\u22B4\u2951\u2960\u21BF\u2958\u21BC\u2952\u21D0\u21D4\u22DA\u2266\u2276\u2AA1\u2A7D\u2272\u{1D50F}\u22D8\u21DA\u013F\u27F5\u27F7\u27F6\u27F8\u27FA\u27F9\u{1D543}\u2199\u2198\u2112\u21B0\u0141\u226A\u2905\u041C\u205F\u2133\u{1D510}\u2213\u{1D544}\u2133\u039C\u040A\u0143\u0147\u0145\u041D\u200B\u200B\u200B\u200B\u226B\u226A\n\u{1D511}\u2060\xA0\u2115\u2AEC\u2262\u226D\u2226\u2209\u2260\u2242\u0338\u2204\u226F\u2271\u2267\u0338\u226B\u0338\u2279\u2A7E\u0338\u2275\u224E\u0338\u224F\u0338\u22EA\u29CF\u0338\u22EC\u226E\u2270\u2278\u226A\u0338\u2A7D\u0338\u2274\u2AA2\u0338\u2AA1\u0338\u2280\u2AAF\u0338\u22E0\u220C\u22EB\u29D0\u0338\u22ED\u228F\u0338\u22E2\u2290\u0338\u22E3\u2282\u20D2\u2288\u2281\u2AB0\u0338\u22E1\u227F\u0338\u2283\u20D2\u2289\u2241\u2244\u2247\u2249\u2224\u{1D4A9}\xD1\u039D\u0152\xD3\xD4\u041E\u0150\u{1D512}\xD2\u014C\u03A9\u039F\u{1D546}\u201C\u2018\u2A54\u{1D4AA}\xD8\xD5\u2A37\xD6\u203E\u23DE\u23B4\u23DC\u2202\u041F\u{1D513}\u03A6\u03A0\xB1\u210C\u2119\u2ABB\u227A\u2AAF\u227C\u227E\u2033\u220F\u2237\u221D\u{1D4AB}\u03A8"\u{1D514}\u211A\u{1D4AC}\u2910\xAE\u0154\u27EB\u21A0\u2916\u0158\u0156\u0420\u211C\u220B\u21CB\u296F\u211C\u03A1\u27E9\u2192\u21E5\u21C4\u2309\u27E7\u295D\u21C2\u2955\u230B\u22A2\u21A6\u295B\u22B3\u29D0\u22B5\u294F\u295C\u21BE\u2954\u21C0\u2953\u21D2\u211D\u2970\u21DB\u211B\u21B1\u29F4\u0429\u0428\u042C\u015A\u2ABC\u0160\u015E\u015C\u0421\u{1D516}\u2193\u2190\u2192\u2191\u03A3\u2218\u{1D54A}\u221A\u25A1\u2293\u228F\u2291\u2290\u2292\u2294\u{1D4AE}\u22C6\u22D0\u22D0\u2286\u227B\u2AB0\u227D\u227F\u220B\u2211\u22D1\u2283\u2287\u22D1\xDE\u2122\u040B\u0426	\u03A4\u0164\u0162\u0422\u{1D517}\u2234\u0398\u205F\u200A\u2009\u223C\u2243\u2245\u2248\u{1D54B}\u20DB\u{1D4AF}\u0166\xDA\u219F\u2949\u040E\u016C\xDB\u0423\u0170\u{1D518}\xD9\u016A_\u23DF\u23B5\u23DD\u22C3\u228E\u0172\u{1D54C}\u2191\u2912\u21C5\u2195\u296E\u22A5\u21A5\u21D1\u21D5\u2196\u2197\u03D2\u03A5\u016E\u{1D4B0}\u0168\xDC\u22AB\u2AEB\u0412\u22A9\u2AE6\u22C1\u2016\u2016\u2223|\u2758\u2240\u200A\u{1D519}\u{1D54D}\u{1D4B1}\u22AA\u0174\u22C0\u{1D51A}\u{1D54E}\u{1D4B2}\u{1D51B}\u039E\u{1D54F}\u{1D4B3}\u042F\u0407\u042E\xDD\u0176\u042B\u{1D51C}\u{1D550}\u{1D4B4}\u0178\u0416\u0179\u017D\u0417\u017B\u200B\u0396\u2128\u2124\u{1D4B5}\xE1\u0103\u223E\u223E\u0333\u223F\xE2\xB4\u0430\xE6\u2061\u{1D51E}\xE0\u2135\u2135\u03B1\u0101\u2A3F&\u2227\u2A55\u2A5C\u2A58\u2A5A\u2220\u29A4\u2220\u2221\u29A8\u29A9\u29AA\u29AB\u29AC\u29AD\u29AE\u29AF\u221F\u22BE\u299D\u2222\xC5\u237C\u0105\u{1D552}\u2248\u2A70\u2A6F\u224A\u224B\'\u2248\u224A\xE5\u{1D4B6}*\u2248\u224D\xE3\xE4\u2233\u2A11\u2AED\u224C\u03F6\u2035\u223D\u22CD\u22BD\u2305\u2305\u23B5\u23B6\u224C\u0431\u201E\u2235\u2235\u29B0\u03F6\u212C\u03B2\u2136\u226C\u{1D51F}\u22C2\u25EF\u22C3\u2A00\u2A01\u2A02\u2A06\u2605\u25BD\u25B3\u2A04\u22C1\u22C0\u290D\u29EB\u25AA\u25B4\u25BE\u25C2\u25B8\u2423\u2592\u2591\u2593\u2588=\u20E5\u2261\u20E5\u2310\u{1D553}\u22A5\u22A5\u22C8\u2557\u2554\u2556\u2553\u2550\u2566\u2569\u2564\u2567\u255D\u255A\u255C\u2559\u2551\u256C\u2563\u2560\u256B\u2562\u255F\u29C9\u2555\u2552\u2510\u250C\u2500\u2565\u2568\u252C\u2534\u229F\u229E\u22A0\u255B\u2558\u2518\u2514\u2502\u256A\u2561\u255E\u253C\u2524\u251C\u2035\u02D8\xA6\u{1D4B7}\u204F\u223D\u22CD\\\u29C5\u27C8\u2022\u2022\u224E\u2AAE\u224F\u224F\u0107\u2229\u2A44\u2A49\u2A4B\u2A47\u2A40\u2229\uFE00\u2041\u02C7\u2A4D\u010D\xE7\u0109\u2A4C\u2A50\u010B\xB8\u29B2\xA2\xB7\u{1D520}\u0447\u2713\u2713\u03C7\u25CB\u29C3\u02C6\u2257\u21BA\u21BB\xAE\u24C8\u229B\u229A\u229D\u2257\u2A10\u2AEF\u29C2\u2663\u2663:\u2254\u2254,@\u2201\u2218\u2201\u2102\u2245\u2A6D\u222E\u{1D554}\u2210\xA9\u2117\u21B5\u2717\u{1D4B8}\u2ACF\u2AD1\u2AD0\u2AD2\u22EF\u2938\u2935\u22DE\u22DF\u21B6\u293D\u222A\u2A48\u2A46\u2A4A\u228D\u2A45\u222A\uFE00\u21B7\u293C\u22DE\u22DF\u22CE\u22CF\xA4\u21B6\u21B7\u22CE\u22CF\u2232\u2231\u232D\u21D3\u2965\u2020\u2138\u2193\u2010\u22A3\u290F\u02DD\u010F\u0434\u2146\u2021\u21CA\u2A77\xB0\u03B4\u29B1\u297F\u{1D521}\u21C3\u21C2\u22C4\u22C4\u2666\u2666\xA8\u03DD\u22F2\xF7\xF7\u22C7\u22C7\u0452\u231E\u230D$\u{1D555}\u02D9\u2250\u2251\u2238\u2214\u22A1\u2306\u2193\u21CA\u21C3\u21C2\u2910\u231F\u230C\u{1D4B9}\u0455\u29F6\u0111\u22F1\u25BF\u25BE\u21F5\u296F\u29A6\u045F\u27FF\u2A77\u2251\xE9\u2A6E\u011B\u2256\xEA\u2255\u044D\u0117\u2147\u2252\u{1D522}\u2A9A\xE8\u2A96\u2A98\u2A99\u23E7\u2113\u2A95\u2A97\u0113\u2205\u2205\u2205\u2003\u2004\u2005\u014B\u2002\u0119\u{1D556}\u22D5\u29E3\u2A71\u03B5\u03B5\u03F5\u2256\u2255\u2242\u2A96\u2A95=\u225F\u2261\u2A78\u29E5\u2253\u2971\u212F\u2250\u2242\u03B7\xF0\xEB\u20AC!\u2203\u2130\u2147\u2252\u0444\u2640\uFB03\uFB00\uFB04\u{1D523}\uFB01fj\u266D\uFB02\u25B1\u0192\u{1D557}\u2200\u22D4\u2AD9\u2A0D\xBD\u2153\xBC\u2155\u2159\u215B\u2154\u2156\xBE\u2157\u215C\u2158\u215A\u215D\u215E\u2044\u2322\u{1D4BB}\u2267\u2A8C\u01F5\u03B3\u03DD\u2A86\u011F\u011D\u0433\u0121\u2265\u22DB\u2265\u2267\u2A7E\u2A7E\u2AA9\u2A80\u2A82\u2A84\u22DB\uFE00\u2A94\u{1D524}\u226B\u22D9\u2137\u0453\u2277\u2A92\u2AA5\u2AA4\u2269\u2A8A\u2A8A\u2A88\u2A88\u2269\u22E7\u{1D558}`\u210A\u2273\u2A8E\u2A90>\u2AA7\u2A7A\u22D7\u2995\u2A7C\u2A86\u2978\u22D7\u22DB\u2A8C\u2277\u2273\u2269\uFE00\u2269\uFE00\u21D4\u200A\xBD\u210B\u044A\u2194\u2948\u21AD\u210F\u0125\u2665\u2665\u2026\u22B9\u{1D525}\u2925\u2926\u21FF\u223B\u21A9\u21AA\u{1D559}\u2015\u{1D4BD}\u210F\u0127\u2043\u2010\xED\u2063\xEE\u0438\u0435\xA1\u21D4\u{1D526}\xEC\u2148\u2A0C\u222D\u29DC\u2129\u0133\u012B\u2111\u2110\u2111\u0131\u22B7\u01B5\u2208\u2105\u221E\u29DD\u0131\u222B\u22BA\u2124\u22BA\u2A17\u2A3C\u0451\u012F\u{1D55A}\u03B9\u2A3C\xBF\u{1D4BE}\u2208\u22F9\u22F5\u22F4\u22F3\u2208\u2062\u0129\u0456\xEF\u0135\u0439\u{1D527}\u0237\u{1D55B}\u{1D4BF}\u0458\u0454\u03BA\u03F0\u0137\u043A\u{1D528}\u0138\u0445\u045C\u{1D55C}\u{1D4C0}\u21DA\u21D0\u291B\u290E\u2266\u2A8B\u2962\u013A\u29B4\u2112\u03BB\u27E8\u2991\u27E8\u2A85\xAB\u2190\u21E4\u291F\u291D\u21A9\u21AB\u2939\u2973\u21A2\u2AAB\u2919\u2AAD\u2AAD\uFE00\u290C\u2772{[\u298B\u298F\u298D\u013E\u013C\u2308{\u043B\u2936\u201C\u201E\u2967\u294B\u21B2\u2264\u2190\u21A2\u21BD\u21BC\u21C7\u2194\u21C6\u21CB\u21AD\u22CB\u22DA\u2264\u2266\u2A7D\u2A7D\u2AA8\u2A7F\u2A81\u2A83\u22DA\uFE00\u2A93\u2A85\u22D6\u22DA\u2A8B\u2276\u2272\u297C\u230A\u{1D529}\u2276\u2A91\u21BD\u21BC\u296A\u2584\u0459\u226A\u21C7\u231E\u296B\u25FA\u0140\u23B0\u23B0\u2268\u2A89\u2A89\u2A87\u2A87\u2268\u22E6\u27EC\u21FD\u27E6\u27F5\u27F7\u27FC\u27F6\u21AB\u21AC\u2985\u{1D55D}\u2A2D\u2A34\u2217_\u25CA\u25CA\u29EB(\u2993\u21C6\u231F\u21CB\u296D\u200E\u22BF\u2039\u{1D4C1}\u21B0\u2272\u2A8D\u2A8F[\u2018\u201A\u0142<\u2AA6\u2A79\u22D6\u22CB\u22C9\u2976\u2A7B\u2996\u25C3\u22B4\u25C2\u294A\u2966\u2268\uFE00\u2268\uFE00\u223A\xAF\u2642\u2720\u2720\u21A6\u21A6\u21A7\u21A4\u21A5\u25AE\u2A29\u043C\u2014\u2221\u{1D52A}\u2127\xB5\u2223*\u2AF0\xB7\u2212\u229F\u2238\u2A2A\u2ADB\u2026\u2213\u22A7\u{1D55E}\u2213\u{1D4C2}\u223E\u03BC\u22B8\u22B8\u22D9\u0338\u226B\u20D2\u226B\u0338\u21CD\u21CE\u22D8\u0338\u226A\u20D2\u226A\u0338\u21CF\u22AF\u22AE\u2207\u0144\u2220\u20D2\u2249\u2A70\u0338\u224B\u0338\u0149\u2249\u266E\u266E\u2115\xA0\u224E\u0338\u224F\u0338\u2A43\u0148\u0146\u2247\u2A6D\u0338\u2A42\u043D\u2013\u2260\u21D7\u2924\u2197\u2197\u2250\u0338\u2262\u2928\u2242\u0338\u2204\u2204\u{1D52B}\u2267\u0338\u2271\u2271\u2267\u0338\u2A7E\u0338\u2A7E\u0338\u2275\u226F\u226F\u21CE\u21AE\u2AF2\u220B\u22FC\u22FA\u220B\u045A\u21CD\u2266\u0338\u219A\u2025\u2270\u219A\u21AE\u2270\u2266\u0338\u2A7D\u0338\u2A7D\u0338\u226E\u2274\u226E\u22EA\u22EC\u2224\u{1D55F}\xAC\u2209\u22F9\u0338\u22F5\u0338\u2209\u22F7\u22F6\u220C\u220C\u22FE\u22FD\u2226\u2226\u2AFD\u20E5\u2202\u0338\u2A14\u2280\u22E0\u2AAF\u0338\u2280\u2AAF\u0338\u21CF\u219B\u2933\u0338\u219D\u0338\u219B\u22EB\u22ED\u2281\u22E1\u2AB0\u0338\u{1D4C3}\u2224\u2226\u2241\u2244\u2244\u2224\u2226\u22E2\u22E3\u2284\u2AC5\u0338\u2288\u2282\u20D2\u2288\u2AC5\u0338\u2281\u2AB0\u0338\u2285\u2AC6\u0338\u2289\u2283\u20D2\u2289\u2AC6\u0338\u2279\xF1\u2278\u22EA\u22EC\u22EB\u22ED\u03BD#\u2116\u2007\u22AD\u2904\u224D\u20D2\u22AC\u2265\u20D2>\u20D2\u29DE\u2902\u2264\u20D2<\u20D2\u22B4\u20D2\u2903\u22B5\u20D2\u223C\u20D2\u21D6\u2923\u2196\u2196\u2927\u24C8\xF3\u229B\u229A\xF4\u043E\u229D\u0151\u2A38\u2299\u29BC\u0153\u29BF\u{1D52C}\u02DB\xF2\u29C1\u29B5\u03A9\u222E\u21BA\u29BE\u29BB\u203E\u29C0\u014D\u03C9\u03BF\u29B6\u2296\u{1D560}\u29B7\u29B9\u2295\u2228\u21BB\u2A5D\u2134\u2134\xAA\xBA\u22B6\u2A56\u2A57\u2A5B\u2134\xF8\u2298\xF5\u2297\u2A36\xF6\u233D\u2225\xB6\u2225\u2AF3\u2AFD\u2202\u043F%.\u2030\u22A5\u2031\u{1D52D}\u03C6\u03D5\u2133\u260E\u03C0\u22D4\u03D6\u210F\u210E\u210F+\u2A23\u229E\u2A22\u2214\u2A25\u2A72\xB1\u2A26\u2A27\xB1\u2A15\u{1D561}\xA3\u227A\u2AB3\u2AB7\u227C\u2AAF\u227A\u2AB7\u227C\u2AAF\u2AB9\u2AB5\u22E8\u227E\u2032\u2119\u2AB5\u2AB9\u22E8\u220F\u232E\u2312\u2313\u221D\u221D\u227E\u22B0\u{1D4C5}\u03C8\u2008\u{1D52E}\u2A0C\u{1D562}\u2057\u{1D4C6}\u210D\u2A16?\u225F"\u21DB\u21D2\u291C\u290F\u2964\u223D\u0331\u0155\u221A\u29B3\u27E9\u2992\u29A5\u27E9\xBB\u2192\u2975\u21E5\u2920\u2933\u291E\u21AA\u21AC\u2945\u2974\u21A3\u219D\u291A\u2236\u211A\u290D\u2773}]\u298C\u298E\u2990\u0159\u0157\u2309}\u0440\u2937\u2969\u201D\u201D\u21B3\u211C\u211B\u211C\u211D\u25AD\xAE\u297D\u230B\u{1D52F}\u21C1\u21C0\u296C\u03C1\u03F1\u2192\u21A3\u21C1\u21C0\u21C4\u21CC\u21C9\u219D\u22CC\u02DA\u2253\u21C4\u21CC\u200F\u23B1\u23B1\u2AEE\u27ED\u21FE\u27E7\u2986\u{1D563}\u2A2E\u2A35)\u2994\u2A12\u21C9\u203A\u{1D4C7}\u21B1]\u2019\u2019\u22CC\u22CA\u25B9\u22B5\u25B8\u29CE\u2968\u211E\u015B\u201A\u227B\u2AB4\u2AB8\u0161\u227D\u2AB0\u015F\u015D\u2AB6\u2ABA\u22E9\u2A13\u227F\u0441\u22C5\u22A1\u2A66\u21D8\u2925\u2198\u2198\xA7;\u2929\u2216\u2216\u2736\u{1D530}\u2322\u266F\u0449\u0448\u2223\u2225\xAD\u03C3\u03C2\u03C2\u223C\u2A6A\u2243\u2243\u2A9E\u2AA0\u2A9D\u2A9F\u2246\u2A24\u2972\u2190\u2216\u2A33\u29E4\u2223\u2323\u2AAA\u2AAC\u2AAC\uFE00\u044C/\u29C4\u233F\u{1D564}\u2660\u2660\u2225\u2293\u2293\uFE00\u2294\u2294\uFE00\u228F\u2291\u228F\u2291\u2290\u2292\u2290\u2292\u25A1\u25A1\u25AA\u25AA\u2192\u{1D4C8}\u2216\u2323\u22C6\u2606\u2605\u03F5\u03D5\xAF\u2282\u2AC5\u2ABD\u2286\u2AC3\u2AC1\u2ACB\u228A\u2ABF\u2979\u2282\u2286\u2AC5\u228A\u2ACB\u2AC7\u2AD5\u2AD3\u227B\u2AB8\u227D\u2AB0\u2ABA\u2AB6\u22E9\u227F\u2211\u266A\u2283\xB9\xB2\xB3\u2AC6\u2ABE\u2AD8\u2287\u2AC4\u27C9\u2AD7\u297B\u2AC2\u2ACC\u228B\u2AC0\u2283\u2287\u2AC6\u228B\u2ACC\u2AC8\u2AD4\u2AD6\u21D9\u2926\u2199\u2199\u292A\xDF\u2316\u03C4\u23B4\u0165\u0163\u0442\u20DB\u2315\u{1D531}\u2234\u2234\u03B8\u03D1\u03D1\u2248\u223C\u2009\u2248\u223C\xFE\u02DC\xD7\u22A0\u2A31\u2A30\u222D\u2928\u22A4\u2336\u2AF1\u{1D565}\u2ADA\u2929\u2034\u2122\u25B5\u25BF\u25C3\u22B4\u225C\u25B9\u22B5\u25EC\u225C\u2A3A\u2A39\u29CD\u2A3B\u23E2\u{1D4C9}\u0446\u045B\u0167\u226C\u219E\u21A0\u21D1\u2963\xFA\u2191\u045E\u016D\xFB\u0443\u21C5\u0171\u296E\u297E\u{1D532}\xF9\u21BF\u21BE\u2580\u231C\u231C\u230F\u25F8\u016B\xA8\u0173\u{1D566}\u2191\u2195\u21BF\u21BE\u228E\u03C5\u03D2\u03C5\u21C8\u231D\u231D\u230E\u016F\u25F9\u{1D4CA}\u22F0\u0169\u25B5\u25B4\u21C8\xFC\u29A7\u21D5\u2AE8\u2AE9\u22A8\u299C\u03F5\u03F0\u2205\u03D5\u03D6\u221D\u2195\u03F1\u03C2\u228A\uFE00\u2ACB\uFE00\u228B\uFE00\u2ACC\uFE00\u03D1\u22B2\u22B3\u0432\u22A2\u2228\u22BB\u225A\u22EE||\u{1D533}\u22B2\u2282\u20D2\u2283\u20D2\u{1D567}\u221D\u22B3\u{1D4CB}\u2ACB\uFE00\u228A\uFE00\u2ACC\uFE00\u228B\uFE00\u299A\u0175\u2A5F\u2227\u2259\u2118\u{1D534}\u{1D568}\u2118\u2240\u2240\u{1D4CC}\u22C2\u25EF\u22C3\u25BD\u{1D535}\u27FA\u27F7\u03BE\u27F8\u27F5\u27FC\u22FB\u2A00\u{1D569}\u2A01\u2A02\u27F9\u27F6\u{1D4CD}\u2A06\u2A04\u25B3\u22C1\u22C0\xFD\u044F\u0177\u044B\xA5\u{1D536}\u0457\u{1D56A}\u{1D4CE}\u044E\xFF\u017A\u017E\u0437\u017C\u2128\u03B6\u{1D537}\u0436\u21DD\u{1D56B}\u{1D4CF}\u200D\u200C'];
  var BUCKET_HASH_1 = 2654435761;
  var BUCKET_HASH_2 = 2246822507;
  var PAIR_TABLE_SIZE = 1024;
  var CHAR_REMAP = (() => {
    const remap = /* @__PURE__ */ new Uint8Array(128);
    for (let code = 48; code <= 57; code++) remap[code] = code - 47;
    for (let code = 65; code <= 90; code++) remap[code] = code - 54;
    for (let code = 97; code <= 122; code++) remap[code] = code - 60;
    return remap;
  })();
  function exactKey(text, nameStart, length) {
    return text.charCodeAt(nameStart) << 25 | text.charCodeAt(nameStart + 1) << 18 | text.charCodeAt(nameStart + length - 2) << 11 | CHAR_REMAP[text.charCodeAt(nameStart + length - 1)] << 5 | length;
  }
  function pairIndex(c0, c12) {
    return (c0 * 3 << 3 ^ c12) & 1023;
  }
  function bucketOne(key, buckets) {
    return (Math.imul(key, BUCKET_HASH_1) >>> 16) * buckets >>> 16;
  }
  function bucketTwo(key, buckets) {
    return (Math.imul(key, BUCKET_HASH_2) >>> 16) * buckets >>> 16;
  }
  function initDecodeData(packed) {
    const [data, values] = packed;
    const nameCount = data.charCodeAt(0) - 48 << 6 | data.charCodeAt(1) - 48;
    const suffixesLength = data.charCodeAt(2) - 48 << 6 | data.charCodeAt(3) - 48;
    const buckets = data.charCodeAt(4) - 48 << 6 | data.charCodeAt(5) - 48;
    const metaStart = 6 + suffixesLength;
    const choicesStart = metaStart + 2 * nameCount;
    const slotCount = 2 * buckets;
    const keys = new Int32Array(slotCount);
    const slotMidOff = new Uint16Array(slotCount);
    const slotValue = new Uint16Array(slotCount);
    const lengthBits = new Uint32Array(PAIR_TABLE_SIZE);
    const middleOffsets = /* @__PURE__ */ new Map();
    const middles = [];
    let name = "";
    let suffixOffset = 6;
    let valueOffset = 0;
    for (let index = 0; index < nameCount; index++) {
      const meta0 = data.charCodeAt(metaStart + 2 * index) - 35;
      const meta1 = data.charCodeAt(metaStart + 2 * index + 1) - 35;
      const prefixLength = meta0 & 31;
      const length = prefixLength + (meta1 & 31);
      const valueLength = (meta1 >> 5) + 1;
      name = name.slice(0, prefixLength) + data.slice(suffixOffset, suffixOffset + length - prefixLength);
      suffixOffset += length - prefixLength;
      const key = exactKey(name, 0, length);
      let slot = 2 * ((data.charCodeAt(choicesStart + Math.floor(index / 6)) - 48 & 1 << index % 6) === 0 ? bucketOne : bucketTwo)(key, buckets);
      if (keys[slot] !== 0) slot += 1;
      keys[slot] = key;
      if (length > 4) {
        const middle = name.slice(2, length - 2);
        const existing = middleOffsets.get(middle);
        if (existing === void 0) {
          middleOffsets.set(middle, middles.length);
          slotMidOff[slot] = middles.length;
          for (let middleIndex = 0; middleIndex < middle.length; middleIndex += 2) middles.push(middle.charCodeAt(middleIndex) | middle.charCodeAt(middleIndex + 1) << 16);
        } else slotMidOff[slot] = existing;
      }
      const pair = pairIndex(name.charCodeAt(0), name.charCodeAt(1));
      lengthBits[pair] |= length <= 16 ? 1 << length - 2 : 32768;
      if ((meta0 & 32) !== 0) lengthBits[pair] |= 1 << length - 2 + 16;
      slotValue[slot] = valueOffset << 2 | valueLength - 1 | (meta0 & 32) >> 4;
      valueOffset += valueLength;
    }
    return {
      keys,
      buckets,
      slotMidOff,
      slotValue,
      values,
      lengthBits,
      middles: new Uint32Array(middles)
    };
  }
  var CHAR_AMP = 38;
  var CHAR_NUM = 35;
  var CHAR_SEMI = 59;
  var CHAR_EQUALS = 61;
  var CHAR_ZERO = 48;
  var CHAR_LOWER_A = 97;
  var CHAR_LOWER_X = 120;
  var CHAR_UPPER_A = 65;
  var TO_LOWER_BIT = 32;
  function isNumber(code) {
    return code - CHAR_ZERO >>> 0 <= 9;
  }
  function isAlphaNumeric(code) {
    return isNumber(code) || (code | TO_LOWER_BIT) - CHAR_LOWER_A >>> 0 <= 25;
  }
  function isEntityInAttributeInvalidEnd(code) {
    return code === CHAR_EQUALS || isAlphaNumeric(code);
  }
  var DecodingMode;
  (function(DecodingMode2) {
    DecodingMode2[DecodingMode2["Legacy"] = 0] = "Legacy";
    DecodingMode2[DecodingMode2["Strict"] = 1] = "Strict";
    DecodingMode2[DecodingMode2["Attribute"] = 2] = "Attribute";
  })(DecodingMode || (DecodingMode = {}));
  var htmlDecode = /* @__PURE__ */ initDecodeData(htmlDecodeData);
  var htmlKeys = /* @__PURE__ */ (() => htmlDecode.keys)();
  var htmlBuckets = /* @__PURE__ */ (() => htmlDecode.buckets)();
  var htmlSlotMidOff = /* @__PURE__ */ (() => htmlDecode.slotMidOff)();
  var htmlLengthBits = /* @__PURE__ */ (() => htmlDecode.lengthBits)();
  var htmlMiddles = /* @__PURE__ */ (() => htmlDecode.middles)();
  var htmlSlotValue = /* @__PURE__ */ (() => htmlDecode.slotValue)();
  var htmlValues = /* @__PURE__ */ (() => htmlDecode.values)();
  function emitHtmlValue(packed) {
    const off = packed >> 2;
    return (packed & 1) === 0 ? htmlValues.charAt(off) : htmlValues.slice(off, off + (packed & 1) + 1);
  }
  function findSlotHtml(text, start, length) {
    const c0 = text.charCodeAt(start);
    const c12 = text.charCodeAt(start + 1);
    const c2 = text.charCodeAt(start + length - 2);
    const c3 = text.charCodeAt(start + length - 1);
    if ((c0 | c12 | c2 | c3) > 127) return -1;
    const key = c0 << 25 | c12 << 18 | c2 << 11 | CHAR_REMAP[c3] << 5 | length;
    let slot = 2 * ((Math.imul(key, BUCKET_HASH_1) >>> 16) * htmlBuckets >>> 16);
    for (let attempt = 0; ; attempt++) {
      if (htmlKeys[slot] === key && (length <= 4 || isMidMatchHtml(slot, text, start, length))) return slot;
      if (htmlKeys[slot + 1] === key && (length <= 4 || isMidMatchHtml(slot + 1, text, start, length))) return slot + 1;
      if (attempt === 1) return -1;
      slot = 2 * ((Math.imul(key, BUCKET_HASH_2) >>> 16) * htmlBuckets >>> 16);
    }
  }
  function isMidMatchHtml(slot, text, start, length) {
    let wordIndex = htmlSlotMidOff[slot];
    let index = start + 2;
    const end = start + length - 2;
    while (index + 1 < end) {
      if ((text.charCodeAt(index) | text.charCodeAt(index + 1) << 16) !== htmlMiddles[wordIndex++]) return false;
      index += 2;
    }
    return index === end || text.charCodeAt(index) === (htmlMiddles[wordIndex] & 65535);
  }
  var NUMERIC_CONSUMED_SHIFT = 21;
  var NUMERIC_CODE_POINT_MASK = 2097151;
  var NUMERIC_CONSUMED_OVERFLOW = 2047;
  var longNumericConsumed = 0;
  function unpackConsumed(packed) {
    const consumed = packed >>> NUMERIC_CONSUMED_SHIFT;
    return consumed === NUMERIC_CONSUMED_OVERFLOW ? longNumericConsumed : consumed;
  }
  var numericDigits = /* @__PURE__ */ (() => {
    const digits = (/* @__PURE__ */ new Uint8Array(128)).fill(255);
    for (let digit = 0; digit < 10; digit++) digits[CHAR_ZERO + digit] = digit;
    for (let digit = 0; digit < 6; digit++) {
      digits[CHAR_UPPER_A + digit] = digit + 10;
      digits[CHAR_LOWER_A + digit] = digit + 10;
    }
    return digits;
  })();
  function parseNumericEntity(input, offset, isStrict) {
    const inputLength = input.length;
    let index = offset;
    let codePoint = 0;
    let digitsStart;
    if ((input.charCodeAt(index) | TO_LOWER_BIT) === CHAR_LOWER_X) {
      index += 1;
      digitsStart = index;
      while (index < inputLength) {
        const char = input.charCodeAt(index);
        if (char >= 128) break;
        const digit = numericDigits[char];
        if (digit <= 15) {
          codePoint = codePoint * 16 + digit;
          index++;
        } else break;
      }
    } else {
      digitsStart = index;
      while (index < inputLength) {
        const char = input.charCodeAt(index);
        if (char >= 128) break;
        const digit = numericDigits[char];
        if (digit <= 9) {
          codePoint = codePoint * 10 + digit;
          index++;
        } else break;
      }
    }
    if (index === digitsStart) return 0;
    if (codePoint > 1114111) codePoint = 1114112;
    let consumed = index - offset + 2;
    if (index < inputLength && input.charCodeAt(index) === CHAR_SEMI) consumed += 1;
    else if (isStrict) return 0;
    if (consumed >= NUMERIC_CONSUMED_OVERFLOW) {
      longNumericConsumed = consumed;
      consumed = NUMERIC_CONSUMED_OVERFLOW;
    }
    return consumed << NUMERIC_CONSUMED_SHIFT | codePoint;
  }
  function findLegacySlot(input, start, maxLength) {
    let legacy = htmlLengthBits[pairIndex(input.charCodeAt(start), input.charCodeAt(start + 1))] >>> 16 & 31;
    while (legacy !== 0) {
      const top = 31 - Math.clz32(legacy);
      legacy ^= 1 << top;
      if (top + 2 > maxLength) continue;
      const slot = findSlotHtml(input, start, top + 2);
      if (slot >= 0 && (htmlSlotValue[slot] & 2) !== 0) return slot << 3 | top + 2;
    }
    return -1;
  }
  function findLongClassMatch(input, start, mode) {
    const length = input.slice(start, start + 32).indexOf(";");
    if (length - 2 >>> 0 <= 29) {
      const slot = findSlotHtml(input, start, length);
      if (slot >= 0) return slot << 6 | length + 1;
    }
    if (mode !== DecodingMode.Strict) {
      const packed = findLegacySlot(input, start, Math.min(31, input.length - start));
      if (packed >= 0) {
        const length2 = packed & 7;
        if (mode !== DecodingMode.Attribute || start + length2 >= input.length || !isEntityInAttributeInvalidEnd(input.charCodeAt(start + length2))) return packed >> 3 << 6 | length2;
      }
    }
    return -1;
  }
  function nextOffset(input, last) {
    if (last >= input.length) return -1;
    return input.charCodeAt(last) === CHAR_AMP ? last : input.indexOf("&", last);
  }
  function decodeHtmlText(input, mode) {
    const isLegacyAllowed = mode !== DecodingMode.Strict;
    let offset = input.indexOf("&");
    if (offset < 0) return input;
    const inputLength = input.length;
    let result = "";
    let last = 0;
    do {
      const start = offset + 1;
      if (start + 1 >= inputLength) break;
      const c0 = input.charCodeAt(start);
      if (c0 === CHAR_AMP) {
        offset = start;
        continue;
      }
      if (c0 === CHAR_NUM) {
        const packed = parseNumericEntity(input, start + 1, !isLegacyAllowed);
        const consumed = unpackConsumed(packed);
        if (consumed === 0) offset = input.indexOf("&", start);
        else {
          if (last !== offset) result += input.slice(last, offset);
          result += codePointToString(packed & NUMERIC_CODE_POINT_MASK);
          last = offset + consumed;
          offset = nextOffset(input, last);
        }
        continue;
      }
      const bits = htmlLengthBits[pairIndex(c0, input.charCodeAt(start + 1))];
      if ((bits & 32768) !== 0) {
        const packed = findLongClassMatch(input, start, mode);
        if (packed >= 0) {
          if (last !== offset) result += input.slice(last, offset);
          result += emitHtmlValue(htmlSlotValue[packed >> 6]);
          last = start + (packed & 63);
          offset = nextOffset(input, last);
        } else offset = input.indexOf("&", start);
        continue;
      }
      let probed = bits & 32767;
      let matched = -1;
      while (probed !== 0) {
        const low = probed & -probed;
        probed ^= low;
        const length = 33 - Math.clz32(low);
        const end = start + length;
        if (end > inputLength) break;
        const isTerminated = end < inputLength && input.charCodeAt(end) === CHAR_SEMI;
        if (!(isTerminated || isLegacyAllowed && (bits >>> length + 14 & 1) !== 0)) continue;
        const slot = findSlotHtml(input, start, length);
        if (slot < 0) continue;
        if (isTerminated) {
          matched = slot << 6 | 32 | length + 1;
          break;
        }
        if ((htmlSlotValue[slot] & 2) !== 0) matched = slot << 6 | length;
      }
      if (matched >= 0) {
        const length = matched & 31;
        if ((matched & 32) !== 0 || mode !== DecodingMode.Attribute || start + length >= inputLength || !isEntityInAttributeInvalidEnd(input.charCodeAt(start + length))) {
          if (last !== offset) result += input.slice(last, offset);
          result += emitHtmlValue(htmlSlotValue[matched >> 6]);
          last = start + length;
          offset = nextOffset(input, last);
          continue;
        }
      }
      offset = input.indexOf("&", start + 1);
    } while (offset >= 0);
    return result + input.slice(last);
  }
  function decodeHTMLAttribute(htmlAttribute) {
    return decodeHtmlText(htmlAttribute, DecodingMode.Attribute);
  }
  function getEscape(char) {
    return char === 34 ? "&quot;" : char === 38 ? "&amp;" : char === 39 ? "&apos;" : char === 60 ? "&lt;" : char === 62 ? "&gt;" : "&nbsp;";
  }
  var xmlEncodeRegex = /["&'<>\u0080-\uFFFF]/g;
  function isXmlEscapable(code) {
    return code >= 128 || code >= 32 && code < 64 && (1342177476 >>> code & 1) === 1;
  }
  function encodeXML(input) {
    const { length } = input;
    let out;
    let last = 0;
    let index = 0;
    while (index < length) {
      const char = input.charCodeAt(index);
      if (!isXmlEscapable(char)) {
        const bound = Math.min(index + 32, length);
        let next = index + 1;
        while (next < bound && !isXmlEscapable(input.charCodeAt(next))) next++;
        if (next < bound) {
          index = next;
          continue;
        }
        if (next >= length) break;
        xmlEncodeRegex.lastIndex = next;
        if (!xmlEncodeRegex.test(input)) break;
        index = xmlEncodeRegex.lastIndex - 1;
        continue;
      }
      if (out === void 0) out = input.substring(0, index);
      else if (last !== index) out += input.substring(last, index);
      if (char < 64) {
        out += getEscape(char);
        last = index += 1;
        continue;
      }
      const cp = input.codePointAt(index);
      out += `&#${cp};`;
      if (cp !== char) index++;
      last = index += 1;
    }
    if (out === void 0) return input;
    if (last < length) out += input.substr(last);
    return out;
  }
  function escapeWithRegex(re, data) {
    re.lastIndex = 0;
    if (!re.test(data)) return data;
    let out = "";
    let last = 0;
    do {
      const index = re.lastIndex - 1;
      if (last !== index) out += data.substring(last, index);
      const char = data.charCodeAt(index);
      out += getEscape(char);
      last = index + 1;
    } while (re.test(data));
    return out + data.substring(last);
  }
  var attributeEscapeRegex = /["&<>\u{A0}]/gu;
  function escapeAttribute(data) {
    return escapeWithRegex(attributeEscapeRegex, data);
  }
  var textEscapeRegex = /[&<>\u{A0}]/gu;
  function escapeText(data) {
    return escapeWithRegex(textEscapeRegex, data);
  }
  var elementNames = new Map("altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence foreignObject glyphRef linearGradient radialGradient textPath".split(" ").map((name) => [name.toLowerCase(), name]));
  var attributeNames = new Map("definitionURL attributeName attributeType baseFrequency baseProfile calcMode clipPathUnits diffuseConstant edgeMode filterUnits glyphRef gradientTransform gradientUnits kernelMatrix kernelUnitLength keyPoints keySplines keyTimes lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits numOctaves pathLength patternContentUnits patternTransform patternUnits pointsAtX pointsAtY pointsAtZ preserveAlpha preserveAspectRatio primitiveUnits refX refY repeatCount repeatDur requiredExtensions requiredFeatures specularConstant specularExponent spreadMethod startOffset stdDeviation stitchTiles surfaceScale systemLanguage tableValues targetX targetY textLength viewBox viewTarget xChannelSelector yChannelSelector zoomAndPan".split(" ").map((name) => [name.toLowerCase(), name]));
  var unencodedElements = new Set("style script xmp iframe noembed noframes plaintext".split(" "));
  var voidElements = new Set("area base basefont br col command embed frame hr img input isindex keygen link meta param source track wbr".split(" "));
  var foreignElements = /* @__PURE__ */ new Set(["svg", "math"]);
  var foreignModeIntegrationPoints = new Set("mi mo mn ms mtext annotation-xml foreignObject desc title".split(" "));
  var mathIntegrationPoints = /* @__PURE__ */ new Set([
    "mi",
    "mo",
    "mn",
    "ms",
    "mtext"
  ]);
  var reHtmlEncoding = /^(?:text\/html|application\/xhtml\+xml)$/i;
  function render(node, options = {}) {
    var _options$xmlMode;
    let nodes = "length" in node ? node : [node];
    const first = nodes.length === 1 ? nodes[0] : void 0;
    if ((first === null || first === void 0 ? void 0 : first.type) === Root) nodes = first.children;
    if (nodes.length === 0) return "";
    const xmlMode = (_options$xmlMode = options.xmlMode) !== null && _options$xmlMode !== void 0 ? _options$xmlMode : false;
    return renderChildren(nodes, options, xmlMode);
  }
  function renderChildren(nodes, options, mode) {
    let output = "";
    let index = 0;
    let close = "";
    let stack;
    let htmlAnnotations;
    while (true) {
      siblings: while (index < nodes.length) {
        const node = nodes[index++];
        switch (node.type) {
          case Tag:
          case Script:
          case Style: {
            const element = node;
            let xmlMode = mode;
            if (typeof xmlMode === "string") {
              if (xmlMode === "foreign") {
                var _elementNames$get;
                element.name = (_elementNames$get = elementNames.get(element.name)) !== null && _elementNames$get !== void 0 ? _elementNames$get : element.name;
              }
              const parent = element.parent;
              if (parent) {
                if (options.xmlMode === "foreign") {
                  if (foreignModeIntegrationPoints.has(parent.name)) xmlMode = false;
                } else if (xmlMode === "foreign") switch (parent.name) {
                  case "foreignObject":
                  case "desc":
                  case "title":
                    xmlMode = false;
                }
                else if (mathIntegrationPoints.has(parent.name) && element.name !== "mglyph" && element.name !== "malignmark") xmlMode = false;
                else if (parent.name === "annotation-xml") {
                  if (element.name === "svg") xmlMode = "foreign";
                  else {
                    let isHtml = htmlAnnotations === null || htmlAnnotations === void 0 ? void 0 : htmlAnnotations.get(parent);
                    if (isHtml === void 0) {
                      isHtml = hasHtmlEncoding(parent.attribs, options);
                      if (parent.children.length > 1) {
                        var _htmlAnnotations;
                        (_htmlAnnotations = htmlAnnotations) !== null && _htmlAnnotations !== void 0 || (htmlAnnotations = /* @__PURE__ */ new Map());
                        htmlAnnotations.set(parent, isHtml);
                      }
                    }
                    if (isHtml) xmlMode = false;
                  }
                }
              }
            }
            if (!xmlMode && foreignElements.has(element.name)) xmlMode = element.name === "math" && options.xmlMode !== "foreign" ? "math" : "foreign";
            const { name, children } = element;
            const isVoid = !xmlMode && voidElements.has(name);
            let tag = `<${name}${formatAttributes(element.attribs, options, xmlMode)}`;
            if (children.length === 0 && (xmlMode ? options.selfClosingTags !== false || xmlMode !== true && name === "br" : options.selfClosingTags && isVoid)) tag += xmlMode ? "/>" : " />";
            else {
              tag += ">";
              if (children.length === 1 && children[0].type === Text) {
                tag += renderText(children[0], options, xmlMode);
                if (!isVoid) tag += `</${name}>`;
              } else if (children.length > 0) {
                const end = isVoid ? "" : `</${name}>`;
                if (index < nodes.length) {
                  stack = {
                    nodes,
                    index,
                    mode,
                    close,
                    parent: stack
                  };
                  close = end;
                } else close = end + close;
                nodes = children;
                index = 0;
                mode = xmlMode;
              } else if (!isVoid) tag += `</${name}>`;
            }
            output += tag;
            continue siblings;
          }
          case Root:
            if (index < nodes.length) {
              stack = {
                nodes,
                index,
                mode,
                close,
                parent: stack
              };
              close = "";
            }
            nodes = node.children;
            index = 0;
            continue siblings;
          default:
            output += renderNode(node, options, mode);
        }
      }
      output += close;
      if (!stack) return output;
      ({ nodes, index, mode, close, parent: stack } = stack);
    }
  }
  function renderNode(node, options, xmlMode) {
    switch (node.type) {
      case Directive:
        return `<${node.data}>`;
      case Comment:
        return `<!--${node.data}-->`;
      case CDATA:
        return `<![CDATA[${node.children[0].data}]]>`;
      case Text:
        return renderText(node, options, xmlMode);
    }
  }
  function renderText(element, options, xmlMode) {
    var _options$encodeEntiti;
    const data = element.data || "";
    if (((_options$encodeEntiti = options.encodeEntities) !== null && _options$encodeEntiti !== void 0 ? _options$encodeEntiti : options.decodeEntities) !== false && !(!xmlMode && element.parent && unencodedElements.has(element.parent.name))) return (xmlMode || options.encodeEntities !== "utf8" ? encodeXML : escapeText)(data);
    return data;
  }
  function replaceQuotes(value) {
    return value.replaceAll('"', "&quot;");
  }
  function hasHtmlEncoding(attributes, options) {
    for (const key in attributes) {
      var _options$encodeEntiti2;
      if (!Object.hasOwn(attributes, key) || key.toLowerCase() !== "encoding") continue;
      let value = String(attributes[key]);
      if (((_options$encodeEntiti2 = options.encodeEntities) !== null && _options$encodeEntiti2 !== void 0 ? _options$encodeEntiti2 : options.decodeEntities) === false) value = decodeHTMLAttribute(value);
      return value === "text/html" || value === "application/xhtml+xml" || reHtmlEncoding.test(value);
    }
    return false;
  }
  function formatAttributes(attributes, options, xmlMode) {
    var _options$encodeEntiti3, _options$emptyAttrs;
    if (!attributes) return "";
    const encode2 = ((_options$encodeEntiti3 = options.encodeEntities) !== null && _options$encodeEntiti3 !== void 0 ? _options$encodeEntiti3 : options.decodeEntities) === false ? replaceQuotes : xmlMode || options.encodeEntities !== "utf8" ? encodeXML : escapeAttribute;
    const isForeign = typeof xmlMode === "string";
    const isShowEmpty = !!((_options$emptyAttrs = options.emptyAttrs) !== null && _options$emptyAttrs !== void 0 ? _options$emptyAttrs : xmlMode);
    let result = "";
    for (const key in attributes) {
      var _attributeNames$get;
      if (!Object.hasOwn(attributes, key)) continue;
      const value = attributes[key];
      const k = isForeign ? (_attributeNames$get = attributeNames.get(key)) !== null && _attributeNames$get !== void 0 ? _attributeNames$get : key : key;
      result += !isShowEmpty && (value == null || value === "") ? ` ${k}` : ` ${k}="${encode2(value == null ? "" : String(value))}"`;
    }
    return result;
  }
  function getOuterHTML(node, options) {
    return render(node, options);
  }
  function getInnerHTML(node, options) {
    return hasChildren(node) ? node.children.map((node2) => getOuterHTML(node2, options)).join("") : "";
  }
  function getText$1(node) {
    return collectText(node, "getText");
  }
  function textContent(node) {
    return collectText(node, "textContent");
  }
  function innerText(node) {
    if (Array.isArray(node)) return node.map(innerText).join("");
    return collectText(node.type === ElementType.Root ? node.children : node, "innerText");
  }
  function collectText(node, rule) {
    let nodes = Array.isArray(node) ? node : readNode(node, rule);
    if (typeof nodes === "string") return nodes;
    let end = nodes.length;
    if (end === 0) return "";
    let text = "";
    let parts = end > 1024 ? [] : void 0;
    const parents = [];
    const indices = [];
    const ends = [];
    let depth = 0;
    let index = 0;
    while (true) {
      if (index >= end) {
        if (depth === 0) return parts ? parts.join("") : text;
        nodes = parents[--depth];
        index = indices[depth];
        end = ends[depth];
        continue;
      }
      const current = nodes[index++];
      if (current === void 0) continue;
      const result = readNode(current, rule);
      if (typeof result === "string") {
        if (parts) {
          if (result.length > 0) parts.push(result);
        } else text += result;
      } else if (result.length > 0) {
        if (index < end) {
          parents[depth] = nodes;
          indices[depth] = index;
          ends[depth++] = end;
        }
        nodes = result;
        end = nodes.length;
        index = 0;
        if (!parts && end > 1024) parts = [text];
      }
    }
  }
  function readNode(node, rule) {
    if (isText(node)) return node.data;
    if (rule === "getText") {
      if (isTag$1(node)) return node.name === "br" ? "\n" : node.children;
      return isCDATA(node) ? node.children : "";
    }
    if (rule === "textContent") return !isComment(node) && hasChildren(node) ? node.children : "";
    return (node.type === ElementType.Tag || isCDATA(node)) && hasChildren(node) ? node.children : "";
  }
  function getFeed(document) {
    const feedRoot = getOneElement(isValidFeed, document);
    if (!feedRoot) return null;
    const isAtom = feedRoot.name === "feed";
    const itemName = isAtom ? "entry" : "item";
    const items = [];
    const lists = [feedRoot.children];
    const indices = [0];
    while (lists.length > 0) {
      const top = lists.length - 1;
      if (indices[top] >= lists[top].length) {
        lists.pop();
        indices.pop();
        continue;
      }
      const node = lists[top][indices[top]++];
      if (isTag$1(node) && node.name === itemName) items.push(node);
      else if (hasChildren(node)) {
        lists.push(node.children);
        indices.push(0);
      }
    }
    if (isAtom) return getAtomFeed(feedRoot, items);
    return getRssFeed(feedRoot, items);
  }
  function getAtomFeed(feedRoot, items) {
    const childs = feedRoot.children;
    const feed = {
      type: "atom",
      items: items.map((item) => {
        const { children } = item;
        const entry = { media: getMediaElements(children) };
        addConditionally(entry, "id", "id", children);
        addConditionally(entry, "title", "title", children);
        const href2 = getAtomLink(children);
        if (href2) entry.link = href2;
        const description = fetch("summary", children) || fetch("content", children);
        if (description) entry.description = description;
        const pubDate = fetch("published", children) || fetch("updated", children);
        if (pubDate) entry.pubDate = new Date(pubDate);
        return entry;
      })
    };
    addConditionally(feed, "id", "id", childs);
    addConditionally(feed, "title", "title", childs);
    const href = getAtomLink(childs);
    if (href) feed.link = href;
    addConditionally(feed, "description", "subtitle", childs);
    const updated = fetch("updated", childs);
    if (updated) feed.updated = new Date(updated);
    const author = getAtomFeedAuthorEmail(childs);
    if (author) feed.author = author;
    return feed;
  }
  function getAtomFeedAuthorEmail(nodes) {
    for (const node of nodes) {
      if (!isTag$1(node) || node.name !== "author") continue;
      const email = getAuthorEmail(node);
      if (email) return email;
    }
    const stack = [];
    let children = nodes;
    let index = 0;
    while (true) {
      if (index === children.length) {
        const frame = stack.pop();
        if (!frame) return void 0;
        ({ children, index } = frame);
        continue;
      }
      const node = children[index++];
      if (isTag$1(node)) {
        const { name } = node;
        if (name === "entry" || name === "feed") continue;
        if (name === "author") {
          if (children !== nodes) {
            const email = getAuthorEmail(node);
            if (email) return email;
          }
          continue;
        }
      } else if (!hasChildren(node)) continue;
      const descendants = node.children;
      if (descendants.length === 0) continue;
      if (index < children.length) stack.push({
        children,
        index
      });
      children = descendants;
      index = 0;
    }
  }
  function getAuthorEmail(author) {
    const stack = [author];
    let isInEmail = false;
    let text = "";
    for (let node = stack.pop(); node; node = stack.pop()) {
      if (isInEmail) {
        if (isText(node)) text += node.data;
      } else if (isTag$1(node) && node.name === "email") {
        isInEmail = true;
        stack.length = 0;
      }
      if (!hasChildren(node)) continue;
      const { children } = node;
      for (let index = children.length - 1; index >= 0; index--) {
        const child = children[index];
        if (!isTag$1(child) || child.name !== "author") stack.push(child);
      }
    }
    return trimCopy(text);
  }
  function getRssFeed(feedRoot, items) {
    var _getOneElement$childr, _getOneElement;
    const childs = (_getOneElement$childr = (_getOneElement = getOneElement("channel", feedRoot.children)) === null || _getOneElement === void 0 ? void 0 : _getOneElement.children) !== null && _getOneElement$childr !== void 0 ? _getOneElement$childr : [];
    const feed = {
      type: feedRoot.name.substr(0, 3),
      id: "",
      items: items.map((item) => {
        const { children } = item;
        const entry = { media: getMediaElements(children) };
        addConditionally(entry, "id", "guid", children);
        addConditionally(entry, "title", "title", children);
        addConditionally(entry, "link", "link", children);
        addConditionally(entry, "description", "description", children);
        const pubDate = fetch("pubDate", children) || fetch("dc:date", children);
        if (pubDate) entry.pubDate = new Date(pubDate);
        return entry;
      })
    };
    addConditionally(feed, "title", "title", childs);
    addConditionally(feed, "link", "link", childs);
    addConditionally(feed, "description", "description", childs);
    const updated = fetch("lastBuildDate", childs);
    if (updated) feed.updated = new Date(updated);
    addConditionally(feed, "author", "managingEditor", childs, true);
    return feed;
  }
  var MEDIA_KEYS_STRING = [
    "url",
    "type",
    "lang"
  ];
  var MEDIA_NUMBERS = [
    ["fileSize", Number.parseInt],
    ["bitrate", Number.parseFloat],
    ["framerate", Number.parseFloat],
    ["samplingrate", Number.parseFloat],
    ["channels", Number.parseInt],
    ["duration", Number.parseFloat],
    ["height", Number.parseInt],
    ["width", Number.parseInt]
  ];
  function getMediaElements(where) {
    return getElementsByTagName("media:content", where).map((element) => {
      const { attribs } = element;
      const media = {
        medium: attribs["medium"],
        isDefault: !!attribs["isDefault"]
      };
      for (const attrib of MEDIA_KEYS_STRING) {
        const value = attribs[attrib];
        if (value) media[attrib] = value;
      }
      for (const [attrib, parse2] of MEDIA_NUMBERS) {
        const value = attribs[attrib];
        if (value) media[attrib] = parse2(value, 10);
      }
      if (attribs["expression"]) media.expression = attribs["expression"];
      return media;
    });
  }
  function getOneElement(tagName, node) {
    return getElementsByTagName(tagName, node, true, 1)[0];
  }
  var ATOM_ALTERNATE = "http://www.iana.org/assignments/relation/alternate";
  function getAtomLink(nodes) {
    let first;
    for (const node of nodes) {
      var _first;
      if (!isTag$1(node) || node.name !== "link") continue;
      const { rel: relation } = node.attribs;
      if (!relation || relation === "alternate" || relation === ATOM_ALTERNATE) return node.attribs["href"];
      (_first = first) !== null && _first !== void 0 || (first = node);
    }
    return first === null || first === void 0 ? void 0 : first.attribs["href"];
  }
  function fetch(tagName, where, shouldRecurse = false) {
    return trimCopy(textContent(getElementsByTagName(tagName, where, shouldRecurse, 1)));
  }
  function trimCopy(text) {
    const trimmed = text.trim();
    return trimmed.length === text.length ? trimmed : ` ${trimmed}`.slice(1);
  }
  function addConditionally(object, property, tagName, where, shouldRecurse = false) {
    const value = fetch(tagName, where, shouldRecurse);
    if (value) object[property] = value;
  }
  function isValidFeed(value) {
    return [
      "rss",
      "feed",
      "rdf:RDF"
    ].includes(value);
  }
  function removeSubsets$1(nodes) {
    if (nodes.length < 2) return nodes;
    const members = new Set(nodes);
    const known = /* @__PURE__ */ new Map();
    let kept = 0;
    for (const node of members) {
      let ancestor = node.parent;
      while (ancestor && !members.has(ancestor) && !known.has(ancestor)) ancestor = ancestor.parent;
      const isContained = ancestor !== null && (members.has(ancestor) || known.get(ancestor) === true);
      for (let walked = node.parent; walked && walked !== ancestor; walked = walked.parent) known.set(walked, isContained);
      if (!isContained) {
        if (nodes[kept] !== node) nodes[kept] = node;
        kept++;
      }
    }
    if (kept !== nodes.length) nodes.length = kept;
    return nodes;
  }
  var DocumentPosition;
  (function(DocumentPosition2) {
    DocumentPosition2[DocumentPosition2["DISCONNECTED"] = 1] = "DISCONNECTED";
    DocumentPosition2[DocumentPosition2["PRECEDING"] = 2] = "PRECEDING";
    DocumentPosition2[DocumentPosition2["FOLLOWING"] = 4] = "FOLLOWING";
    DocumentPosition2[DocumentPosition2["CONTAINS"] = 8] = "CONTAINS";
    DocumentPosition2[DocumentPosition2["CONTAINED_BY"] = 16] = "CONTAINED_BY";
  })(DocumentPosition || (DocumentPosition = {}));
  function compareDocumentPosition(nodeA, nodeB) {
    if (nodeA === nodeB) return 0;
    const aParents = [];
    const bParents = [];
    let current = hasChildren(nodeA) ? nodeA : nodeA.parent;
    while (current) {
      aParents.push(current);
      current = current.parent;
    }
    current = hasChildren(nodeB) ? nodeB : nodeB.parent;
    while (current) {
      bParents.push(current);
      current = current.parent;
    }
    let a = aParents.length - 1;
    let b = bParents.length - 1;
    while (a >= 0 && b >= 0 && aParents[a] === bParents[b]) {
      a--;
      b--;
    }
    if (a === aParents.length - 1) return DocumentPosition.DISCONNECTED;
    const sharedParent = aParents[a + 1];
    const siblings = sharedParent.children;
    const aSibling = a >= 0 ? aParents[a] : nodeA;
    const bSibling = b >= 0 ? bParents[b] : nodeB;
    if (siblings.indexOf(aSibling) > siblings.indexOf(bSibling)) {
      if (sharedParent === nodeB) return DocumentPosition.FOLLOWING | DocumentPosition.CONTAINED_BY;
      return DocumentPosition.FOLLOWING;
    }
    if (sharedParent === nodeA) return DocumentPosition.PRECEDING | DocumentPosition.CONTAINS;
    return DocumentPosition.PRECEDING;
  }
  function uniqueSort(nodes) {
    const lastIndex = /* @__PURE__ */ new Map();
    for (let index = 0; index < nodes.length; index++) if (index in nodes) lastIndex.set(nodes[index], index);
    nodes = nodes.filter((node, index) => lastIndex.get(node) === index);
    if (nodes.length >= 32) {
      const roots = [];
      climb: for (const node of nodes) {
        let child = node;
        while (true) {
          const { parent } = child;
          if (parent === null) {
            roots.push(child);
            continue climb;
          }
          const known = lastIndex.get(parent);
          if (known !== void 0) {
            if (typeof known === "number") lastIndex.set(parent, known < 0 ? known - 1 : parent);
            else if (known !== parent) lastIndex.set(parent, -2);
            continue climb;
          }
          lastIndex.set(parent, child);
          child = parent;
        }
      }
      const sorted = [];
      const rootOf = /* @__PURE__ */ new Map();
      const stack = [];
      const links = [];
      walk: for (const root of roots) {
        let node = root;
        let next = lastIndex.get(root);
        while (true) {
          while (typeof next === "object" && next !== null && next !== node) {
            node = next;
            next = lastIndex.get(node);
          }
          if (next === void 0 || next === null) break walk;
          let count = Number.POSITIVE_INFINITY;
          if (typeof next === "number" && next < 0) count = -next;
          else {
            if (roots.length > 1) {
              rootOf.set(node, root);
              lastIndex.set(node, sorted.length);
            }
            sorted.push(node);
            if (next !== node) count = 0;
          }
          if (count > 0 && hasChildren(node)) {
            const { children } = node;
            const start = stack.length;
            for (let index = 0; count > 0 && index < children.length; index++) {
              const child = children[index];
              const link = lastIndex.get(child);
              if (link !== void 0) {
                if (link === null || child.parent !== node) break walk;
                lastIndex.set(child, null);
                stack.push(child);
                links.push(link);
                count--;
              }
            }
            for (let a = start, b = stack.length - 1; a < b; a++, b--) {
              const child = stack[a];
              stack[a] = stack[b];
              stack[b] = child;
              const link = links[a];
              links[a] = links[b];
              links[b] = link;
            }
          }
          const found = stack.pop();
          if (found === void 0) continue walk;
          node = found;
          next = links.pop();
        }
      }
      if (sorted.length === nodes.length) {
        if (roots.length === 1) return sorted;
        nodes.sort((a, b) => rootOf.get(a) === rootOf.get(b) ? lastIndex.get(a) - lastIndex.get(b) : 0);
        return nodes;
      }
    }
    nodes.sort((a, b) => {
      const relative = compareDocumentPosition(a, b);
      if (relative & DocumentPosition.PRECEDING) return -1;
      if (relative & DocumentPosition.FOLLOWING) return 1;
      return 0;
    });
    return nodes;
  }
  function removeElement(element) {
    if (element.prev) element.prev.next = element.next;
    if (element.next) element.next.prev = element.prev;
    if (element.parent) {
      const childs = element.parent.children;
      const childsIndex = childs.lastIndexOf(element);
      if (childsIndex !== -1) childs.splice(childsIndex, 1);
    }
    element.next = null;
    element.prev = null;
    element.parent = null;
  }
  function isInclusiveAncestor(node, target) {
    if (!("children" in node)) return node === target;
    let list = node.children;
    let index = 0;
    let pending;
    for (let current = target; current !== null && current !== node.parent; current = current.parent) {
      if (current === node) return true;
      if (index === list.length) {
        const next = pending === null || pending === void 0 ? void 0 : pending.pop();
        if (next === void 0) return false;
        list = next;
        index = 0;
      }
      const descendant = list[index++];
      if ("children" in descendant && descendant.children.length > 0) {
        if (index === list.length) {
          list = descendant.children;
          index = 0;
        } else {
          var _pending;
          (_pending = pending) !== null && _pending !== void 0 || (pending = []);
          pending.push(descendant.children);
        }
      }
    }
    return false;
  }
  function replaceElement(element, replacement) {
    if (isInclusiveAncestor(replacement, element)) return;
    removeElement(replacement);
    replacement.prev = element.prev;
    if (replacement.prev) replacement.prev.next = replacement;
    replacement.next = element.next;
    if (replacement.next) replacement.next.prev = replacement;
    replacement.parent = element.parent;
    if (replacement.parent) {
      const { children } = replacement.parent;
      const elementIndex = children.lastIndexOf(element);
      if (elementIndex === -1) return;
      children[elementIndex] = replacement;
      element.parent = null;
    }
    element.prev = null;
    element.next = null;
  }
  function appendChild(parent, child) {
    if (isInclusiveAncestor(child, parent)) return;
    removeElement(child);
    child.next = null;
    child.parent = parent;
    parent.children.push(child);
    if (parent.children.length > 1) {
      const sibling = parent.children[parent.children.length - 2];
      sibling.next = child;
      child.prev = sibling;
    } else child.prev = null;
  }
  function append(element, next) {
    if (isInclusiveAncestor(next, element)) return;
    removeElement(next);
    const { parent } = element;
    const currentNext = element.next;
    next.next = currentNext;
    next.prev = element;
    element.next = next;
    next.parent = parent;
    if (currentNext) {
      currentNext.prev = next;
      if (parent) {
        const childs = parent.children;
        childs.splice(childs.lastIndexOf(currentNext), 0, next);
      }
    } else if (parent) parent.children.push(next);
  }
  function prependChild(parent, child) {
    if (isInclusiveAncestor(child, parent)) return;
    removeElement(child);
    child.parent = parent;
    child.prev = null;
    parent.children.unshift(child);
    if (parent.children.length === 1) child.next = null;
    else {
      const [, sibling] = parent.children;
      sibling.prev = child;
      child.next = sibling;
    }
  }
  function prepend(element, previous) {
    if (isInclusiveAncestor(previous, element)) return;
    removeElement(previous);
    const { parent } = element;
    if (parent) {
      const childs = parent.children;
      childs.splice(childs.indexOf(element), 0, previous);
    }
    if (element.prev) element.prev.next = previous;
    previous.parent = parent;
    previous.prev = element.prev;
    previous.next = element;
    element.prev = previous;
  }
  var dist_exports = /* @__PURE__ */ __exportAll({
    DocumentPosition: () => DocumentPosition,
    append: () => append,
    appendChild: () => appendChild,
    compareDocumentPosition: () => compareDocumentPosition,
    existsOne: () => existsOne$1,
    filter: () => filter,
    find: () => find,
    findAll: () => findAll$2,
    findOne: () => findOne$2,
    getAttributeValue: () => getAttributeValue$1,
    getChildren: () => getChildren$1,
    getElementById: () => getElementById,
    getElements: () => getElements,
    getElementsByClassName: () => getElementsByClassName,
    getElementsByTagName: () => getElementsByTagName,
    getElementsByTagType: () => getElementsByTagType,
    getFeed: () => getFeed,
    getInnerHTML: () => getInnerHTML,
    getName: () => getName$1,
    getOuterHTML: () => getOuterHTML,
    getParent: () => getParent$1,
    getSiblings: () => getSiblings$1,
    getText: () => getText$1,
    hasAttrib: () => hasAttrib$1,
    innerText: () => innerText,
    nextElementSibling: () => nextElementSibling,
    prepend: () => prepend,
    prependChild: () => prependChild,
    prevElementSibling: () => prevElementSibling,
    removeElement: () => removeElement,
    removeSubsets: () => removeSubsets$1,
    replaceElement: () => replaceElement,
    testElement: () => testElement,
    textContent: () => textContent,
    uniqueSort: () => uniqueSort
  });
  var reChars = /[-[\]{}()*+?.,\\^$|#\s]/g;
  var whitespaceRe = /\s/;
  function escapeRegex(value) {
    return value.replace(reChars, "\\$&");
  }
  var caseInsensitiveAttributes = /* @__PURE__ */ new Set([
    "accept",
    "accept-charset",
    "align",
    "alink",
    "axis",
    "bgcolor",
    "charset",
    "checked",
    "clear",
    "codetype",
    "color",
    "compact",
    "declare",
    "defer",
    "dir",
    "direction",
    "disabled",
    "enctype",
    "face",
    "frame",
    "hreflang",
    "http-equiv",
    "lang",
    "language",
    "link",
    "media",
    "method",
    "multiple",
    "nohref",
    "noresize",
    "noshade",
    "nowrap",
    "readonly",
    "rel",
    "rev",
    "rules",
    "scope",
    "scrolling",
    "selected",
    "shape",
    "target",
    "text",
    "type",
    "valign",
    "valuetype",
    "vlink"
  ]);
  function shouldIgnoreCase(selector, options) {
    return typeof selector.ignoreCase === "boolean" ? selector.ignoreCase : selector.ignoreCase === "quirks" ? !!options.quirksMode : !options.xmlMode && caseInsensitiveAttributes.has(selector.name);
  }
  var attributeRules = {
    equals(next, data, options) {
      const { adapter } = options;
      const { name } = data;
      let { value } = data;
      if (shouldIgnoreCase(data, options)) {
        value = value.toLowerCase();
        return (element) => {
          const attribute = adapter.getAttributeValue(element, name);
          return attribute != null && attribute.length === value.length && attribute.toLowerCase() === value && next(element);
        };
      }
      return (element) => adapter.getAttributeValue(element, name) === value && next(element);
    },
    hyphen(next, data, options) {
      const { adapter } = options;
      const { name } = data;
      let { value } = data;
      const { length } = value;
      if (shouldIgnoreCase(data, options)) {
        value = value.toLowerCase();
        return function hyphenIC(element) {
          const attribute = adapter.getAttributeValue(element, name);
          return attribute != null && (attribute.length === length || attribute.charAt(length) === "-") && attribute.substr(0, length).toLowerCase() === value && next(element);
        };
      }
      return function hyphen(element) {
        const attribute = adapter.getAttributeValue(element, name);
        return attribute != null && (attribute.length === length || attribute.charAt(length) === "-") && attribute.substr(0, length) === value && next(element);
      };
    },
    element(next, data, options) {
      const { adapter } = options;
      const { name, value } = data;
      if (whitespaceRe.test(value)) return falseFunc$1;
      const regex = new RegExp(`(?:^|\\s)${escapeRegex(value)}(?:$|\\s)`, shouldIgnoreCase(data, options) ? "i" : "");
      return function element(node) {
        const attribute = adapter.getAttributeValue(node, name);
        return attribute != null && attribute.length >= value.length && regex.test(attribute) && next(node);
      };
    },
    exists(next, { name }, { adapter }) {
      return (element) => adapter.hasAttrib(element, name) && next(element);
    },
    start(next, data, options) {
      const { adapter } = options;
      const { name } = data;
      let { value } = data;
      const { length } = value;
      if (length === 0) return falseFunc$1;
      if (shouldIgnoreCase(data, options)) {
        value = value.toLowerCase();
        return (element) => {
          const attribute = adapter.getAttributeValue(element, name);
          return attribute != null && attribute.length >= length && attribute.substr(0, length).toLowerCase() === value && next(element);
        };
      }
      return (element) => {
        var _adapter$getAttribute;
        return !!((_adapter$getAttribute = adapter.getAttributeValue(element, name)) === null || _adapter$getAttribute === void 0 ? void 0 : _adapter$getAttribute.startsWith(value)) && next(element);
      };
    },
    end(next, data, options) {
      const { adapter } = options;
      const { name } = data;
      let { value } = data;
      const length = -value.length;
      if (length === 0) return falseFunc$1;
      if (shouldIgnoreCase(data, options)) {
        value = value.toLowerCase();
        return (element) => {
          var _adapter$getAttribute2;
          return ((_adapter$getAttribute2 = adapter.getAttributeValue(element, name)) === null || _adapter$getAttribute2 === void 0 ? void 0 : _adapter$getAttribute2.substr(length).toLowerCase()) === value && next(element);
        };
      }
      return (element) => {
        var _adapter$getAttribute3;
        return !!((_adapter$getAttribute3 = adapter.getAttributeValue(element, name)) === null || _adapter$getAttribute3 === void 0 ? void 0 : _adapter$getAttribute3.endsWith(value)) && next(element);
      };
    },
    any(next, data, options) {
      const { adapter } = options;
      const { name, value } = data;
      if (value === "") return falseFunc$1;
      if (shouldIgnoreCase(data, options)) {
        const regex = new RegExp(escapeRegex(value), "i");
        return function anyIC(element) {
          const attribute = adapter.getAttributeValue(element, name);
          return attribute != null && attribute.length >= value.length && regex.test(attribute) && next(element);
        };
      }
      return (element) => {
        var _adapter$getAttribute4;
        return !!((_adapter$getAttribute4 = adapter.getAttributeValue(element, name)) === null || _adapter$getAttribute4 === void 0 ? void 0 : _adapter$getAttribute4.includes(value)) && next(element);
      };
    },
    not(next, data, options) {
      const { adapter } = options;
      const { name } = data;
      let { value } = data;
      if (value === "") return (element) => !!adapter.getAttributeValue(element, name) && next(element);
      if (shouldIgnoreCase(data, options)) {
        value = value.toLowerCase();
        return (element) => {
          const attribute = adapter.getAttributeValue(element, name);
          return (attribute == null || attribute.length !== value.length || attribute.toLowerCase() !== value) && next(element);
        };
      }
      return (element) => adapter.getAttributeValue(element, name) !== value && next(element);
    }
  };
  function findAll$1(query, nodes, options) {
    const { adapter, xmlMode = false } = options;
    const result = [];
    const nodeStack = [nodes];
    const indexStack = [0];
    for (; ; ) {
      if (indexStack[0] >= nodeStack[0].length) {
        if (nodeStack.length === 1) return result;
        nodeStack.shift();
        indexStack.shift();
        continue;
      }
      const element = nodeStack[0][indexStack[0]++];
      if (!adapter.isTag(element)) continue;
      if (query(element)) result.push(element);
      if (xmlMode || adapter.getName(element) !== "template") {
        const children = adapter.getChildren(element);
        if (children.length > 0) {
          nodeStack.unshift(children);
          indexStack.unshift(0);
        }
      }
    }
  }
  function findOne$1(query, nodes, options) {
    const { adapter, xmlMode = false } = options;
    const nodeStack = [nodes];
    const indexStack = [0];
    for (; ; ) {
      if (indexStack[0] >= nodeStack[0].length) {
        if (nodeStack.length === 1) return null;
        nodeStack.shift();
        indexStack.shift();
        continue;
      }
      const element = nodeStack[0][indexStack[0]++];
      if (!adapter.isTag(element)) continue;
      if (query(element)) return element;
      if (xmlMode || adapter.getName(element) !== "template") {
        const children = adapter.getChildren(element);
        if (children.length > 0) {
          nodeStack.unshift(children);
          indexStack.unshift(0);
        }
      }
    }
  }
  function getNextSiblings(element, adapter) {
    const siblings = adapter.getSiblings(element);
    if (siblings.length <= 1) return [];
    const elementIndex = siblings.indexOf(element);
    if (elementIndex === -1 || elementIndex === siblings.length - 1) return [];
    return siblings.slice(elementIndex + 1).filter(adapter.isTag);
  }
  function getElementParent(node, adapter) {
    const parent = adapter.getParent(node);
    return parent != null && adapter.isTag(parent) ? parent : null;
  }
  var textControl = "input:is([type=text i],[type=search i],[type=url i],[type=tel i],[type=email i],[type=password i],[type=date i],[type=month i],[type=week i],[type=time i],[type=datetime-local i],[type=number i])";
  var aliases = {
    "any-link": ":is(a, area, link)[href]",
    link: ":any-link:not(:visited)",
    disabled: `:is(
        :is(button, input, select, textarea, optgroup, option)[disabled],
        optgroup[disabled] > option,
        fieldset[disabled]:not(fieldset[disabled] legend:first-of-type *)
    )`,
    enabled: ":is(button, input, select, textarea, optgroup, option, fieldset):not(:disabled)",
    checked: ":is(:is(input[type=radio], input[type=checkbox])[checked], :selected)",
    required: ":is(input, select, textarea)[required]",
    optional: ":is(input, select, textarea):not([required])",
    "read-only": `[readonly]:is(textarea, ${textControl})`,
    "read-write": `:not([readonly]):is(textarea, ${textControl})`,
    /**
    * `:selected` matches option elements that have the `selected` attribute,
    * or are the first option element in a select element that does not have
    * the `multiple` attribute and does not have any option elements with the
    * `selected` attribute.
    * @see https://html.spec.whatwg.org/multipage/form-elements.html#concept-option-selectedness
    */
    selected: "option:is([selected], select:not([multiple]):not(:has(> option[selected])) > :first-of-type)",
    checkbox: "[type=checkbox]",
    file: "[type=file]",
    password: "[type=password]",
    radio: "[type=radio]",
    reset: "[type=reset]",
    image: "[type=image]",
    submit: "[type=submit]",
    parent: ":not(:empty)",
    header: ":is(h1, h2, h3, h4, h5, h6)",
    button: ":is(button, input[type=button])",
    input: ":is(input, textarea, select, button)",
    text: "input:is(:not([type!='']), [type=text])"
  };
  function trueFunc() {
    return true;
  }
  function falseFunc() {
    return false;
  }
  function compile$1(parsed) {
    const a = parsed[0];
    const b = parsed[1] - 1;
    if (b < 0 && a <= 0) return falseFunc;
    if (a === -1) return (index) => index <= b;
    if (a === 0) return (index) => index === b;
    if (a === 1) return b < 0 ? trueFunc : (index) => index >= b;
    const absA = Math.abs(a);
    const bModulo = (b % absA + absA) % absA;
    return a > 1 ? (index) => index >= b && index % absA === bModulo : (index) => index <= b && index % absA === bModulo;
  }
  var whitespace = /* @__PURE__ */ new Set([
    9,
    10,
    12,
    13,
    32
  ]);
  var ZERO = "0".charCodeAt(0);
  var NINE = "9".charCodeAt(0);
  function parse$2(formula) {
    formula = formula.trim().toLowerCase();
    switch (formula) {
      case "even":
        return [2, 0];
      case "odd":
        return [2, 1];
    }
    let index = 0;
    let a = 0;
    let sign = readSign();
    let number = readNumber();
    if (index < formula.length && formula.charAt(index) === "n") {
      var _number;
      index++;
      a = sign * ((_number = number) !== null && _number !== void 0 ? _number : 1);
      skipWhitespace();
      if (index < formula.length) {
        sign = readSign();
        skipWhitespace();
        number = readNumber();
      } else sign = number = 0;
    }
    if (number === null || index < formula.length) throw new Error(`n-th rule couldn't be parsed ('${formula}')`);
    return [a, sign * number];
    function readSign() {
      switch (formula.charAt(index)) {
        case "-":
          index++;
          return -1;
        case "+":
          index++;
      }
      return 1;
    }
    function readNumber() {
      const start = index;
      let value = 0;
      while (index < formula.length && formula.charCodeAt(index) >= ZERO && formula.charCodeAt(index) <= NINE) {
        value = value * 10 + (formula.charCodeAt(index) - ZERO);
        index++;
      }
      return index === start ? null : value;
    }
    function skipWhitespace() {
      while (index < formula.length && whitespace.has(formula.charCodeAt(index))) index++;
    }
  }
  function nthCheck(formula) {
    return compile$1(parse$2(formula));
  }
  function cacheParentResults(next, { adapter, cacheResults }, matches2) {
    if (cacheResults === false || typeof WeakMap === "undefined") return (element) => next(element) && matches2(element);
    const resultCache = /* @__PURE__ */ new WeakMap();
    function addResultToCache(element) {
      const result = matches2(element);
      resultCache.set(element, result);
      return result;
    }
    return function cachedMatcher(element) {
      if (!next(element)) return false;
      if (resultCache.has(element)) {
        var _resultCache$get;
        return (_resultCache$get = resultCache.get(element)) !== null && _resultCache$get !== void 0 ? _resultCache$get : false;
      }
      let node = element;
      do {
        const parent = getElementParent(node, adapter);
        if (parent === null) return addResultToCache(element);
        node = parent;
      } while (!resultCache.has(node));
      return resultCache.get(node) ? addResultToCache(element) : false;
    };
  }
  function _objectWithoutPropertiesLoose(r, e) {
    if (null == r) return {};
    var t = {};
    for (var n in r) if ({}.hasOwnProperty.call(r, n)) {
      if (e.includes(n)) continue;
      t[n] = r[n];
    }
    return t;
  }
  function _objectWithoutProperties(e, t) {
    if (null == e) return {};
    var o, r, i = _objectWithoutPropertiesLoose(e, t);
    if (Object.getOwnPropertySymbols) {
      var s = Object.getOwnPropertySymbols(e);
      for (r = 0; r < s.length; r++) o = s[r], t.includes(o) || {}.propertyIsEnumerable.call(e, o) && (i[o] = e[o]);
    }
    return i;
  }
  var _excluded = ["context", "rootFunc"];
  function copyOptions(options) {
    const { context: _, rootFunc: __ } = options;
    return _objectWithoutProperties(options, _excluded);
  }
  function extendedFilter(tag, range) {
    if (range[0] !== "*" && range[0] !== tag[0]) return false;
    let tagIndex = 1;
    for (let rangeIndex = 1; rangeIndex < range.length; rangeIndex++) {
      if (range[rangeIndex] === "*") continue;
      while (tagIndex < tag.length && tag[tagIndex] !== range[rangeIndex]) if (tag[tagIndex++].length <= 1) return false;
      if (tagIndex >= tag.length) return false;
      tagIndex++;
    }
    return true;
  }
  var nthOfRegex = new RegExp("^(.+?)\\s+of\\s+(.+)$", "is");
  function compileNth(reverse, ofType) {
    return function nth(next, rule, options, context, compileToken2) {
      const { adapter, equals } = options;
      const ofMatch = ofType ? null : rule.match(nthOfRegex);
      const nthCheck$1 = nthCheck(ofMatch ? ofMatch[1].trim() : rule);
      if (nthCheck$1 === falseFunc$1) return falseFunc$1;
      const ofSelector = ofMatch && compileToken2 ? compileToken2(parse$3(ofMatch[2].trim()), copyOptions(options), context) : void 0;
      if (ofSelector === falseFunc$1) return falseFunc$1;
      if (nthCheck$1 === trueFunc$1 && !ofSelector) return (element) => getElementParent(element, adapter) !== null && next(element);
      const shouldCount = ofSelector ? (_element, sibling) => ofSelector(sibling) : ofType ? (element, sibling) => adapter.getName(sibling) === adapter.getName(element) : trueFunc$1;
      if (reverse) return function nthLast(element) {
        if (ofSelector && !ofSelector(element)) return false;
        const siblings = adapter.getSiblings(element);
        let pos = 0;
        for (let index = siblings.length - 1; index >= 0; index--) {
          const sibling = siblings[index];
          if (equals(element, sibling)) break;
          if (adapter.isTag(sibling) && shouldCount(element, sibling)) pos++;
        }
        return nthCheck$1(pos) && next(element);
      };
      return function nth2(element) {
        if (ofSelector && !ofSelector(element)) return false;
        const siblings = adapter.getSiblings(element);
        let pos = 0;
        for (const sibling of siblings) {
          if (equals(element, sibling)) break;
          if (adapter.isTag(sibling) && shouldCount(element, sibling)) pos++;
        }
        return nthCheck$1(pos) && next(element);
      };
    };
  }
  var filters = {
    contains(next, text, options) {
      const { getText: getText2 } = options.adapter;
      return cacheParentResults(next, options, (element) => getText2(element).includes(text));
    },
    icontains(next, text, options) {
      const itext = text.toLowerCase();
      const { getText: getText2 } = options.adapter;
      return cacheParentResults(next, options, (element) => getText2(element).toLowerCase().includes(itext));
    },
    "nth-child": compileNth(false, false),
    "nth-last-child": compileNth(true, false),
    "nth-of-type": compileNth(false, true),
    "nth-last-of-type": compileNth(true, true),
    root(next, _rule, { adapter }) {
      return (element) => getElementParent(element, adapter) === null && next(element);
    },
    scope(next, rule, options, context) {
      const { equals } = options;
      if (!context || context.length === 0) return filters["root"](next, rule, options);
      if (context.length === 1) return (element) => equals(context[0], element) && next(element);
      return (element) => context.includes(element) && next(element);
    },
    lang(next, code, { adapter }) {
      const ranges = code.split(",").map((r) => r.trim()).filter((r) => r.length > 0).map((r) => r.replace(/^['"]|['"]$/g, "").toLowerCase().split("-"));
      return function lang(element) {
        let node = element;
        while (node != null) {
          var _adapter$getAttribute;
          const value = (_adapter$getAttribute = adapter.getAttributeValue(node, "xml:lang")) !== null && _adapter$getAttribute !== void 0 ? _adapter$getAttribute : adapter.getAttributeValue(node, "lang");
          if (value != null) {
            if (!value) return ranges.some((r) => r[0] === "") && next(element);
            const tag = value.toLowerCase().split("-");
            return ranges.some((r) => extendedFilter(tag, r)) && next(element);
          }
          const parent = adapter.getParent(node);
          node = parent != null && adapter.isTag(parent) ? parent : null;
        }
        return ranges.some((r) => r[0] === "") && next(element);
      };
    },
    hover: dynamicStatePseudo("isHovered"),
    visited: dynamicStatePseudo("isVisited"),
    active: dynamicStatePseudo("isActive")
  };
  function dynamicStatePseudo(name) {
    return function dynamicPseudo(next, _rule, { adapter }) {
      const filterFunction = adapter[name];
      if (typeof filterFunction !== "function") return falseFunc$1;
      return function active(element) {
        return filterFunction(element) && next(element);
      };
    };
  }
  var isDocumentWhiteSpace = /^[ \t\r\n]*$/;
  var pseudos = {
    empty(element, { adapter }) {
      const children = adapter.getChildren(element);
      return children.every((element2) => !adapter.isTag(element2)) && children.every((element2) => isDocumentWhiteSpace.test(adapter.getText(element2)));
    },
    "first-child"(element, { adapter, equals }) {
      if (adapter.prevElementSibling) return adapter.prevElementSibling(element) == null;
      const firstChild = adapter.getSiblings(element).find((sibling) => adapter.isTag(sibling));
      return firstChild != null && equals(element, firstChild);
    },
    "last-child"(element, { adapter, equals }) {
      const siblings = adapter.getSiblings(element);
      for (let index = siblings.length - 1; index >= 0; index--) {
        if (equals(element, siblings[index])) return true;
        if (adapter.isTag(siblings[index])) break;
      }
      return false;
    },
    "first-of-type"(element, { adapter, equals }) {
      const siblings = adapter.getSiblings(element);
      const elementName = adapter.getName(element);
      for (const currentSibling of siblings) {
        if (equals(element, currentSibling)) return true;
        if (adapter.isTag(currentSibling) && adapter.getName(currentSibling) === elementName) break;
      }
      return false;
    },
    "last-of-type"(element, { adapter, equals }) {
      const siblings = adapter.getSiblings(element);
      const elementName = adapter.getName(element);
      for (let index = siblings.length - 1; index >= 0; index--) {
        const currentSibling = siblings[index];
        if (equals(element, currentSibling)) return true;
        if (adapter.isTag(currentSibling) && adapter.getName(currentSibling) === elementName) break;
      }
      return false;
    },
    "only-of-type"(element, { adapter, equals }) {
      const elementName = adapter.getName(element);
      return adapter.getSiblings(element).every((sibling) => equals(element, sibling) || !adapter.isTag(sibling) || adapter.getName(sibling) !== elementName);
    },
    "only-child"(element, { adapter, equals }) {
      return adapter.getSiblings(element).every((sibling) => equals(element, sibling) || !adapter.isTag(sibling));
    }
  };
  function verifyPseudoArguments(pseudoClassCondition, name, subselect, argumentIndex) {
    if (subselect === null) {
      if (pseudoClassCondition.length > argumentIndex) throw new Error(`Pseudo-class :${name} requires an argument`);
    } else if (pseudoClassCondition.length === argumentIndex) throw new Error(`Pseudo-class :${name} doesn't have any arguments`);
  }
  function isTraversal(token) {
    return token.type === "_flexibleDescendant" || isTraversal$1(token);
  }
  function sortRules(array) {
    const ratings = array.map(getQuality);
    for (let index = 1; index < array.length; index++) {
      const procNew = ratings[index];
      if (procNew < 0) continue;
      for (let currentIndex = index; currentIndex > 0 && procNew < ratings[currentIndex - 1]; currentIndex--) {
        const token = array[currentIndex];
        array[currentIndex] = array[currentIndex - 1];
        array[currentIndex - 1] = token;
        ratings[currentIndex] = ratings[currentIndex - 1];
        ratings[currentIndex - 1] = procNew;
      }
    }
  }
  function getAttributeQuality(token) {
    switch (token.action) {
      case AttributeAction.Exists:
        return 10;
      case AttributeAction.Equals:
        return token.name === "id" ? 9 : 8;
      case AttributeAction.Not:
        return 7;
      case AttributeAction.Start:
        return 6;
      case AttributeAction.End:
        return 6;
      case AttributeAction.Any:
        return 5;
      case AttributeAction.Hyphen:
        return 4;
      case AttributeAction.Element:
        return 3;
    }
  }
  function getQuality(token) {
    switch (token.type) {
      case SelectorType.Universal:
        return 50;
      case SelectorType.Tag:
        return 30;
      case SelectorType.Attribute:
        return Math.floor(getAttributeQuality(token) / (token.ignoreCase ? 2 : 1));
      case SelectorType.Pseudo:
        return token.data ? token.name === "has" || token.name === "contains" || token.name === "icontains" ? 0 : Array.isArray(token.data) ? Math.max(0, Math.min(...token.data.map((d) => Math.min(...d.map(getQuality))))) : 2 : 3;
      default:
        return -1;
    }
  }
  function includesScopePseudo(t) {
    return t.type === SelectorType.Pseudo && (t.name === "scope" || Array.isArray(t.data) && t.data.some((data) => data.some(includesScopePseudo)));
  }
  var PLACEHOLDER_ELEMENT = {};
  function hasDependsOnCurrentElement(selector) {
    return selector.some((sel) => sel.length > 0 && (isTraversal(sel[0]) || sel.some(includesScopePseudo)));
  }
  var is$1 = (next, token, options, context, compileToken2) => {
    const compiledToken = compileToken2(token, copyOptions(options), context);
    return compiledToken === trueFunc$1 ? next : compiledToken === falseFunc$1 ? falseFunc$1 : (element) => compiledToken(element) && next(element);
  };
  var subselects = {
    is: is$1,
    /**
    * `:matches` and `:where` are aliases for `:is`.
    */
    matches: is$1,
    where: is$1,
    not(next, token, options, context, compileToken2) {
      const compiledToken = compileToken2(token, copyOptions(options), context);
      return compiledToken === falseFunc$1 ? next : compiledToken === trueFunc$1 ? falseFunc$1 : (element) => !compiledToken(element) && next(element);
    },
    has(next, subselect, options, _context, compileToken2) {
      const { adapter } = options;
      const copiedOptions = copyOptions(options);
      copiedOptions.relativeSelector = true;
      const context = subselect.some((s) => s.some(isTraversal)) ? [PLACEHOLDER_ELEMENT] : void 0;
      const skipCache = hasDependsOnCurrentElement(subselect);
      const compiled = compileToken2(subselect, copiedOptions, context);
      if (compiled === falseFunc$1) return falseFunc$1;
      if (context && compiled !== trueFunc$1) return skipCache ? (element) => {
        if (!next(element)) return false;
        context[0] = element;
        const childs = adapter.getChildren(element);
        return findOne$1(compiled, compiled.shouldTestNextSiblings ? [...childs, ...getNextSiblings(element, adapter)] : childs, options) !== null;
      } : cacheParentResults(next, options, (element) => {
        context[0] = element;
        return findOne$1(compiled, adapter.getChildren(element), options) !== null;
      });
      const hasOne = (element) => findOne$1(compiled, adapter.getChildren(element), options) !== null;
      return skipCache ? (element) => next(element) && hasOne(element) : cacheParentResults(next, options, hasOne);
    }
  };
  function compilePseudoSelector(next, selector, options, context, compileToken2) {
    var _options$pseudos;
    const { name, data } = selector;
    if (Array.isArray(data)) {
      if (!(name in subselects)) throw new Error(`Unknown pseudo-class :${name}(${data})`);
      return subselects[name](next, data, options, context, compileToken2);
    }
    const userPseudo = (_options$pseudos = options.pseudos) === null || _options$pseudos === void 0 ? void 0 : _options$pseudos[name];
    const stringPseudo = typeof userPseudo === "string" ? userPseudo : aliases[name];
    if (typeof stringPseudo === "string") {
      if (data != null) throw new Error(`Pseudo ${name} doesn't have any arguments`);
      const alias = parse$3(stringPseudo);
      return subselects["is"](next, alias, options, context, compileToken2);
    }
    if (typeof userPseudo === "function") {
      verifyPseudoArguments(userPseudo, name, data, 1);
      return (element) => userPseudo(element, data) && next(element);
    }
    if (name in filters) return filters[name](next, data, options, context, compileToken2);
    if (name in pseudos) {
      const pseudo = pseudos[name];
      verifyPseudoArguments(pseudo, name, data, 2);
      return (element) => pseudo(element, options, data) && next(element);
    }
    throw new Error(`Unknown pseudo-class :${name}`);
  }
  function compileGeneralSelector(next, selector, options, context, compileToken2, hasExpensiveSubselector) {
    const { adapter, equals, cacheResults } = options;
    switch (selector.type) {
      case SelectorType.PseudoElement:
        throw new Error("Pseudo-elements are not supported by css-select");
      case SelectorType.ColumnCombinator:
        throw new Error("Column combinators are not yet supported by css-select");
      case SelectorType.Attribute:
        if (selector.namespace != null) throw new Error("Namespaced attributes are not yet supported by css-select");
        if (!options.xmlMode || options.lowerCaseAttributeNames) selector.name = selector.name.toLowerCase();
        return attributeRules[selector.action](next, selector, options);
      case SelectorType.Pseudo:
        return compilePseudoSelector(next, selector, options, context, compileToken2);
      case SelectorType.Tag: {
        if (selector.namespace != null) throw new Error("Namespaced tag names are not yet supported by css-select");
        let { name } = selector;
        if (!options.xmlMode || options.lowerCaseTags) name = name.toLowerCase();
        return function tag(element) {
          return adapter.getName(element) === name && next(element);
        };
      }
      case SelectorType.Descendant: {
        if (!hasExpensiveSubselector || cacheResults === false || typeof WeakMap === "undefined") return function descendant(element) {
          let current = element;
          while (current = getElementParent(current, adapter)) if (next(current)) return true;
          return false;
        };
        const resultCache = /* @__PURE__ */ new WeakMap();
        return function cachedDescendant(element) {
          let current = element;
          let result;
          while (current = getElementParent(current, adapter)) {
            const cached = resultCache.get(current);
            if (cached === void 0) {
              var _result;
              (_result = result) !== null && _result !== void 0 || (result = { matches: false });
              result.matches = next(current);
              resultCache.set(current, result);
              if (result.matches) return true;
            } else {
              if (result) result.matches = cached.matches;
              return cached.matches;
            }
          }
          return false;
        };
      }
      case "_flexibleDescendant":
        return function flexibleDescendant(element) {
          let current = element;
          do {
            if (next(current)) return true;
            current = getElementParent(current, adapter);
          } while (current);
          return false;
        };
      case SelectorType.Parent:
        return function parent(element) {
          return adapter.getChildren(element).some((element2) => adapter.isTag(element2) && next(element2));
        };
      case SelectorType.Child:
        return function child(element) {
          const parent = getElementParent(element, adapter);
          return parent !== null && next(parent);
        };
      case SelectorType.Sibling:
        return function sibling(element) {
          const siblings = adapter.getSiblings(element);
          for (const currentSibling of siblings) {
            if (equals(element, currentSibling)) break;
            if (adapter.isTag(currentSibling) && next(currentSibling)) return true;
          }
          return false;
        };
      case SelectorType.Adjacent:
        if (adapter.prevElementSibling) return function adjacent(element) {
          const previous = adapter.prevElementSibling(element);
          return previous != null && next(previous);
        };
        return function adjacent(element) {
          const siblings = adapter.getSiblings(element);
          let lastElement;
          for (const currentSibling of siblings) {
            if (equals(element, currentSibling)) break;
            if (adapter.isTag(currentSibling)) lastElement = currentSibling;
          }
          return !!lastElement && next(lastElement);
        };
      case SelectorType.Universal:
        if (selector.namespace != null && selector.namespace !== "*") throw new Error("Namespaced universal selectors are not yet supported by css-select");
        return next;
    }
  }
  var DESCENDANT_TOKEN = { type: SelectorType.Descendant };
  var FLEXIBLE_DESCENDANT_TOKEN = { type: "_flexibleDescendant" };
  var SCOPE_TOKEN = {
    type: SelectorType.Pseudo,
    name: "scope",
    data: null
  };
  function absolutize(token, { adapter }, context) {
    const hasContext = !!(context === null || context === void 0 ? void 0 : context.every((element) => element === PLACEHOLDER_ELEMENT || adapter.isTag(element) && getElementParent(element, adapter) !== null));
    for (const t of token) {
      if (t.length > 0 && isTraversal(t[0]) && t[0].type !== SelectorType.Descendant) {
      } else if (hasContext && !t.some(includesScopePseudo)) t.unshift(DESCENDANT_TOKEN);
      else continue;
      t.unshift(SCOPE_TOKEN);
    }
  }
  function compileToken(token, options, compilationContext) {
    for (const rules of token) sortRules(rules);
    const { context = compilationContext, rootFunc: rootFunction = trueFunc$1 } = options;
    const isArrayContext = Array.isArray(context);
    const finalContext = context && (Array.isArray(context) ? context : [context]);
    if (options.relativeSelector !== false) absolutize(token, options, finalContext);
    else if (token.some((t) => t.length > 0 && isTraversal(t[0]))) throw new Error("Relative selectors are not allowed when the `relativeSelector` option is disabled");
    let shouldTestNextSiblings = false;
    let query = falseFunc$1;
    combineLoop: for (const rules of token) {
      if (rules.length >= 2) {
        const [first, second] = rules;
        if (first.type !== SelectorType.Pseudo || first.name !== "scope") {
        } else if (isArrayContext && second.type === SelectorType.Descendant) rules[1] = FLEXIBLE_DESCENDANT_TOKEN;
        else if (second.type === SelectorType.Adjacent || second.type === SelectorType.Sibling) shouldTestNextSiblings = true;
      }
      let next = rootFunction;
      let hasExpensiveSubselector = false;
      for (const rule of rules) {
        next = compileGeneralSelector(next, rule, options, finalContext, compileToken, hasExpensiveSubselector);
        if (getQuality(rule) === 0) hasExpensiveSubselector = true;
        if (next === falseFunc$1) continue combineLoop;
      }
      if (next === rootFunction) return rootFunction;
      query = query === falseFunc$1 ? next : or(query, next);
    }
    query.shouldTestNextSiblings = shouldTestNextSiblings;
    return query;
  }
  function or(a, b) {
    return (element) => a(element) || b(element);
  }
  var defaultEquals = (a, b) => a === b;
  var defaultOptions = {
    adapter: _objectSpread2(_objectSpread2({}, dist_exports), {}, { isTag: isTag$1 }),
    equals: defaultEquals
  };
  function convertOptionFormats(options) {
    var _finalOptions$adapter, _finalOptions$equals, _finalOptions$adapter2, _finalOptions$adapter3;
    const finalOptions = options !== null && options !== void 0 ? options : defaultOptions;
    (_finalOptions$adapter = finalOptions.adapter) !== null && _finalOptions$adapter !== void 0 || (finalOptions.adapter = defaultOptions.adapter);
    (_finalOptions$equals = finalOptions.equals) !== null && _finalOptions$equals !== void 0 || (finalOptions.equals = (_finalOptions$adapter2 = (_finalOptions$adapter3 = finalOptions.adapter) === null || _finalOptions$adapter3 === void 0 ? void 0 : _finalOptions$adapter3.equals) !== null && _finalOptions$adapter2 !== void 0 ? _finalOptions$adapter2 : defaultEquals);
    return finalOptions;
  }
  function compile(selector, options, context) {
    const convertedOptions = convertOptionFormats(options);
    const next = _compileUnsafe(selector, convertedOptions, context);
    return next === falseFunc$1 ? falseFunc$1 : (element) => convertedOptions.adapter.isTag(element) && next(element);
  }
  function _compileUnsafe(selector, options, context) {
    return compileToken(typeof selector === "string" ? parse$3(selector) : selector, convertOptionFormats(options), context);
  }
  function getSelectorFunction(searchFunction) {
    return function select(query, elements, options) {
      const convertedOptions = convertOptionFormats(options);
      if (typeof query !== "function") query = _compileUnsafe(query, convertedOptions, elements);
      const filteredElements = prepareContext(elements, convertedOptions.adapter, query.shouldTestNextSiblings);
      return searchFunction(query, filteredElements, convertedOptions);
    };
  }
  function prepareContext(elements, adapter, shouldTestNextSiblings = false) {
    if (shouldTestNextSiblings) elements = appendNextSiblings(elements, adapter);
    return Array.isArray(elements) ? adapter.removeSubsets(elements) : adapter.getChildren(elements);
  }
  function appendNextSiblings(element, adapter) {
    const elements = Array.isArray(element) ? [...element] : [element];
    const elementsLength = elements.length;
    for (let index = 0; index < elementsLength; index++) {
      const nextSiblings = getNextSiblings(elements[index], adapter);
      elements.push(...nextSiblings);
    }
    return elements;
  }
  var selectAll = getSelectorFunction((query, elements, options) => query === falseFunc$1 || !elements || elements.length === 0 ? [] : findAll$1(query, elements, options));
  var selectOne = getSelectorFunction((query, elements, options) => query === falseFunc$1 || !elements || elements.length === 0 ? null : findOne$1(query, elements, options));
  function is(element, query, options) {
    return (typeof query === "function" ? query : compile(query, options))(element);
  }
  function arr_back(arr) {
    return arr[arr.length - 1];
  }
  function isTag(node) {
    return node && node.nodeType === 1;
  }
  function getAttributeValue(elem, name) {
    return isTag(elem) ? elem.getAttribute(name) : void 0;
  }
  function getName(elem) {
    return (elem && elem.rawTagName || "").toLowerCase();
  }
  function getChildren(node) {
    return node && node.childNodes;
  }
  function getParent(node) {
    return node ? node.parentNode : null;
  }
  function getText(node) {
    return node.text;
  }
  function removeSubsets(nodes) {
    let idx = nodes.length;
    let node;
    let ancestor;
    let replace;
    while (--idx > -1) {
      node = ancestor = nodes[idx];
      nodes[idx] = null;
      replace = true;
      while (ancestor) {
        if (nodes.indexOf(ancestor) > -1) {
          replace = false;
          nodes.splice(idx, 1);
          break;
        }
        ancestor = getParent(ancestor);
      }
      if (replace) nodes[idx] = node;
    }
    return nodes;
  }
  function existsOne(test, elems) {
    return elems.some((elem) => {
      return isTag(elem) ? test(elem) || existsOne(test, getChildren(elem)) : false;
    });
  }
  function getSiblings(node) {
    const parent = getParent(node);
    return parent ? getChildren(parent) : [];
  }
  function hasAttrib(elem, name) {
    return getAttributeValue(elem, name) !== void 0;
  }
  function findOne(test, elems) {
    let elem = null;
    for (let i = 0, l = elems === null || elems === void 0 ? void 0 : elems.length; i < l && !elem; i++) {
      const el = elems[i];
      if (test(el)) elem = el;
      else {
        const childs = getChildren(el);
        if (childs && childs.length > 0) elem = findOne(test, childs);
      }
    }
    return elem;
  }
  function findAll(test, nodes) {
    const result = [];
    const stack = [];
    for (let i = nodes.length - 1; i >= 0; i--) stack.push(nodes[i]);
    while (stack.length > 0) {
      const node = stack.pop();
      if (!isTag(node)) continue;
      if (test(node)) result.push(node);
      const childs = getChildren(node);
      if (childs) for (let i = childs.length - 1; i >= 0; i--) stack.push(childs[i]);
    }
    return result;
  }
  var matcher = {
    isTag,
    getAttributeValue,
    getName,
    getChildren,
    getParent,
    getText,
    removeSubsets,
    existsOne,
    getSiblings,
    hasAttrib,
    findOne,
    findAll
  };
  var VoidTag = class {
    constructor(addClosingSlash = false, tags) {
      this.addClosingSlash = addClosingSlash;
      if (Array.isArray(tags)) this.voidTags = tags.reduce((set, tag) => {
        return set.add(tag.toLowerCase()).add(tag.toUpperCase()).add(tag);
      }, /* @__PURE__ */ new Set());
      else this.voidTags = [
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr"
      ].reduce((set, tag) => {
        return set.add(tag.toLowerCase()).add(tag.toUpperCase()).add(tag);
      }, /* @__PURE__ */ new Set());
    }
    formatNode(tag, attrs, innerHTML) {
      const addClosingSlash = this.addClosingSlash;
      const closingSpace = addClosingSlash && attrs && !attrs.endsWith(" ") ? " " : "";
      const closingSlash = addClosingSlash ? `${closingSpace}/` : "";
      return this.isVoidElement(tag.toLowerCase()) ? `<${tag}${attrs}${closingSlash}>` : `<${tag}${attrs}>${innerHTML}</${tag}>`;
    }
    isVoidElement(tag) {
      return this.voidTags.has(tag);
    }
  };
  var TextNode = class TextNode2 extends Node {
    clone() {
      return new TextNode2(this._rawText, null);
    }
    constructor(rawText, parentNode = null, range) {
      super(parentNode, range);
      this.nodeType = 3;
      this.rawTagName = "";
      this._rawText = rawText;
    }
    get rawText() {
      return this._rawText;
    }
    /**
    * Set rawText and invalidate trimmed caches
    */
    set rawText(text) {
      this._rawText = text;
      this._trimmedRawText = void 0;
      this._trimmedText = void 0;
    }
    /**
    * Returns raw text with all whitespace trimmed except single leading/trailing non-breaking space
    */
    get trimmedRawText() {
      if (this._trimmedRawText !== void 0) return this._trimmedRawText;
      this._trimmedRawText = trimText(this.rawText);
      return this._trimmedRawText;
    }
    /**
    * Returns text with all whitespace trimmed except single leading/trailing non-breaking space
    */
    get trimmedText() {
      if (this._trimmedText !== void 0) return this._trimmedText;
      this._trimmedText = trimText(this.text);
      return this._trimmedText;
    }
    /**
    * Get unescaped text value of current node and its children.
    * @return {string} text content
    */
    get text() {
      var _this$parentNode$rawT, _this$parentNode;
      if (/^(script|style)$/i.test((_this$parentNode$rawT = (_this$parentNode = this.parentNode) === null || _this$parentNode === void 0 ? void 0 : _this$parentNode.rawTagName) !== null && _this$parentNode$rawT !== void 0 ? _this$parentNode$rawT : "")) return this.rawText;
      return decodeHTML(this.rawText);
    }
    get textContent() {
      return this.text;
    }
    set textContent(val) {
      var _this$parentNode$rawT2, _this$parentNode2;
      this.rawText = /^(script|style)$/i.test((_this$parentNode$rawT2 = (_this$parentNode2 = this.parentNode) === null || _this$parentNode2 === void 0 ? void 0 : _this$parentNode2.rawTagName) !== null && _this$parentNode$rawT2 !== void 0 ? _this$parentNode$rawT2 : "") ? val : encode(val);
    }
    /**
    * Detect if the node contains only white space.
    * @return {boolean}
    */
    get isWhitespace() {
      return /^(\s|&nbsp;)*$/.test(this.rawText);
    }
    toString() {
      return this.rawText;
    }
  };
  function trimText(text) {
    let i = 0;
    let startPos;
    let endPos;
    while (i >= 0 && i < text.length) {
      if (/\S/.test(text[i])) {
        if (startPos === void 0) {
          startPos = i;
          i = text.length;
        } else {
          endPos = i;
          i = void 0;
        }
      }
      if (startPos === void 0) i++;
      else i--;
    }
    if (startPos === void 0) startPos = 0;
    if (endPos === void 0) endPos = text.length - 1;
    const hasLeadingSpace = startPos > 0 && /[^\S\r\n]/.test(text[startPos - 1]);
    const hasTrailingSpace = endPos < text.length - 1 && /[^\S\r\n]/.test(text[endPos + 1]);
    return (hasLeadingSpace ? " " : "") + text.slice(startPos, endPos + 1) + (hasTrailingSpace ? " " : "");
  }
  function decode(val) {
    return decodeHTML(val);
  }
  function isRawTextElement(el) {
    return /^(script|style)$/i.test(el.rawTagName);
  }
  function textOf(el) {
    if (isRawTextElement(el)) return el.rawText;
    if (/^br$/i.test(el.rawTagName)) return "\n";
    let text = "";
    let raw = "";
    for (const child of el.childNodes) if (child instanceof HTMLElement) {
      text += decode(raw) + textOf(child);
      raw = "";
    } else if (child.nodeType === 8) {
      text += decode(raw);
      raw = "";
    } else raw += child.rawText;
    return text + decode(raw);
  }
  var hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  var selectOptions = {
    xmlMode: true,
    adapter: matcher,
    pseudos: {
      empty(elem) {
        return !matcher.getChildren(elem).some((child) => matcher.isTag(child) || matcher.getText(child) !== "");
      },
      enabled: ":not(:disabled)"
    }
  };
  function decodeAttribute(val) {
    return decodeHTMLAttribute$1(val);
  }
  var Htags = [
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup"
  ];
  var Dtags = [
    "details",
    "dialog",
    "dd",
    "div",
    "dt"
  ];
  var Ftags = [
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form"
  ];
  var tableTags = [
    "table",
    "td",
    "tr"
  ];
  var htmlTags = [
    "address",
    "article",
    "aside",
    "blockquote",
    "br",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "ul"
  ];
  var kBlockElements = /* @__PURE__ */ new Set();
  function addToKBlockElement(...args) {
    const addToSet = (array) => {
      for (let index = 0; index < array.length; index++) {
        const element = array[index];
        kBlockElements.add(element);
        kBlockElements.add(element.toUpperCase());
      }
    };
    for (const arg of args) addToSet(arg);
  }
  addToKBlockElement(Htags, Dtags, Ftags, tableTags, htmlTags);
  var DOMTokenList = class {
    _validate(c) {
      if (c === "") throw new Error("DOMException in DOMTokenList.add: The token provided must not be empty.");
      if (/[\t\n\f\r ]/.test(c)) throw new Error(`DOMException in DOMTokenList.add: The token '${c}' contains HTML space characters, which are not valid in tokens.`);
    }
    constructor(valuesInit = [], afterUpdate = () => null) {
      this._set = new Set(valuesInit);
      this._afterUpdate = afterUpdate;
    }
    add(...tokens) {
      tokens.forEach((c) => this._validate(c));
      tokens.forEach((c) => this._set.add(c));
      this._afterUpdate(this);
    }
    /**
    * Replace c1 with c2, keeping its position. Adds c2 if c1 is not in the list.
    */
    replace(c12, c2) {
      this._validate(c2);
      if (this._set.has(c12) && c12 !== c2) {
        const values = Array.from(this._set);
        this._set.clear();
        for (const c of values) this._set.add(c === c12 ? c2 : c);
      } else this._set.add(c2);
      this._afterUpdate(this);
    }
    remove(...tokens) {
      let removed = false;
      for (const c of tokens) if (this._set.delete(c)) removed = true;
      if (removed) this._afterUpdate(this);
    }
    /**
    * Toggle c, or only add it (force true) or only remove it (force false).
    * Returns true if c is present afterwards.
    */
    toggle(c, force) {
      this._validate(c);
      const has = this._set.has(c);
      const add = force === void 0 ? !has : force;
      if (add !== has) {
        if (add) this._set.add(c);
        else this._set.delete(c);
        this._afterUpdate(this);
      }
      return add;
    }
    contains(c) {
      return this._set.has(c);
    }
    get length() {
      return this._set.size;
    }
    values() {
      return this._set.values();
    }
    get value() {
      return Array.from(this._set.values());
    }
    toString() {
      return Array.from(this._set.values()).join(" ");
    }
    /**
    * Replace the tokens without notifying the element
    * @internal
    */
    _reset(values) {
      this._set = new Set(values);
    }
  };
  function splitClassNames(value) {
    return value.split(/[\t\n\f\r ]+/).filter(Boolean);
  }
  var HTMLElement = class HTMLElement2 extends Node {
    /**
    * Quote attribute values
    * @param attr attribute value
    * @returns {string} quoted value
    */
    quoteAttribute(attr) {
      if (attr == null) return "null";
      return `"${attr.replace(/"/g, "&quot;")}"`;
    }
    /**
    * Creates an instance of HTMLElement.
    * @param keyAttrs	id and class attribute
    * @param [rawAttrs]	attributes in string
    *
    * @memberof HTMLElement
    */
    constructor(tagName, keyAttrs, rawAttrs = "", parentNode = null, range, voidTag = new VoidTag(), _parseOptions = {}) {
      super(parentNode, range);
      this.rawAttrs = rawAttrs;
      this.voidTag = voidTag;
      this._rawAttrsSeparator = " ";
      this.nodeType = 1;
      this.rawTagName = tagName;
      this.rawAttrs = rawAttrs || "";
      this._id = keyAttrs.id || "";
      this.childNodes = [];
      this._parseOptions = _parseOptions;
      this.classList = new DOMTokenList(keyAttrs.class ? splitClassNames(keyAttrs.class) : [], (classList) => this.setAttribute("class", classList.toString()));
      if (keyAttrs.id) {
        if (!rawAttrs) this.rawAttrs = `id="${keyAttrs.id}"`;
      }
      if (keyAttrs.class) {
        if (!rawAttrs) {
          const cls = `class="${this.classList.toString()}"`;
          if (this.rawAttrs) this.rawAttrs += ` ${cls}`;
          else this.rawAttrs = cls;
        }
      }
    }
    /**
    * Remove Child element from childNodes array
    * @param {HTMLElement} node     node to remove
    */
    removeChild(node) {
      const children = this.childNodes;
      this.childNodes = children.filter((child) => child !== node);
      if (this.childNodes.length !== children.length && node.parentNode === this) node.parentNode = null;
      return this;
    }
    /**
    * Exchanges given child with new child
    * @param {HTMLElement} oldNode     node to exchange
    * @param {HTMLElement} newNode     new node
    */
    exchangeChild(oldNode, newNode) {
      if (oldNode === newNode || !this.childNodes.includes(oldNode)) return this;
      newNode.remove();
      this.childNodes = this.childNodes.map((child) => {
        if (child === oldNode) return newNode;
        return child;
      });
      oldNode.parentNode = null;
      newNode.parentNode = this;
      return this;
    }
    get tagName() {
      return this.rawTagName ? this.rawTagName.toUpperCase() : this.rawTagName;
    }
    set tagName(newname) {
      this.rawTagName = newname.toLowerCase();
    }
    get localName() {
      return this.rawTagName.toLowerCase();
    }
    get isVoidElement() {
      return this.voidTag.isVoidElement(this.localName);
    }
    get id() {
      return this._id;
    }
    set id(newid) {
      this.setAttribute("id", newid);
    }
    /**
    * Get escpaed (as-it) text value of current node and its children.
    * @return {string} text content
    */
    get rawText() {
      if (/^br$/i.test(this.rawTagName)) return "\n";
      return this.childNodes.reduce((pre, cur) => {
        return pre += cur.rawText;
      }, "");
    }
    get textContent() {
      return textOf(this);
    }
    set textContent(val) {
      const content = [new TextNode(isRawTextElement(this) ? val : encode(val), this)];
      this.childNodes = content;
    }
    /**
    * Get unescaped text value of current node and its children.
    * @return {string} text content
    */
    get text() {
      return textOf(this);
    }
    /**
    * Get structured Text (with '\n' etc.)
    * @return {string} structured text
    */
    get structuredText() {
      let currentBlock = [];
      const blocks = [currentBlock];
      function dfs(node) {
        if (node.nodeType === 1) {
          if (kBlockElements.has(node.rawTagName)) {
            if (currentBlock.length > 0) blocks.push(currentBlock = []);
            node.childNodes.forEach(dfs);
            if (currentBlock.length > 0) blocks.push(currentBlock = []);
          } else node.childNodes.forEach(dfs);
        } else if (node.nodeType === 3) {
          if (node.isWhitespace) {
            if (currentBlock.length > 0) currentBlock.prependWhitespace = true;
          } else {
            let text = node.trimmedText;
            if (currentBlock.prependWhitespace) {
              text = ` ${text}`;
              currentBlock.prependWhitespace = false;
            }
            currentBlock.push(text);
          }
        }
      }
      dfs(this);
      return blocks.map((block) => {
        return block.join("").replace(/\s{2,}/g, " ").trim();
      }).join("\n").replace(/\s+$/, "");
    }
    toString() {
      return this.serialize([this]);
    }
    get innerHTML() {
      return this.serialize(this.childNodes);
    }
    serialize(nodes) {
      const out = [];
      const stack = [...nodes].reverse();
      while (stack.length > 0) {
        const item = stack.pop();
        if (typeof item === "string") out.push(item);
        else if (item instanceof HTMLElement2) {
          const tag = item.rawTagName;
          if (tag) {
            const rawAttrs = item.rawAttrs;
            const attrs = rawAttrs ? `${item._rawAttrsSeparator}${rawAttrs}` : "";
            if (item.voidTag.isVoidElement(tag.toLowerCase())) {
              out.push(item.voidTag.formatNode(tag, attrs, ""));
              continue;
            }
            out.push(`<${tag}${attrs}>`);
            stack.push(`</${tag}>`);
          }
          for (let i = item.childNodes.length - 1; i >= 0; i--) stack.push(item.childNodes[i]);
        } else out.push(item.toString());
      }
      return out.join("");
    }
    set innerHTML(content) {
      const r = parseContent(this, content, this._parseOptions);
      const nodes = r.childNodes.length ? r.childNodes : [new TextNode(content, this)];
      resetParent(nodes, this);
      resetParent(this.childNodes, null);
      this.childNodes = nodes;
    }
    set_content(content, options = {}) {
      if (content instanceof Node) content = [content];
      else if (typeof content == "string") {
        options = _objectSpread2(_objectSpread2({}, this._parseOptions), options);
        const r = parseContent(this, content, options);
        content = r.childNodes.length ? r.childNodes : [new TextNode(r.innerHTML, this)];
      }
      resetParent(this.childNodes, null);
      resetParent(content, this);
      this.childNodes = content;
      return this;
    }
    replaceWith(...nodes) {
      const parent = this.parentNode;
      if (!parent) return this;
      const content = nodes.map((node) => {
        if (node instanceof Node) return [node];
        else if (typeof node == "string") {
          const r = parse$1(node, this._parseOptions);
          return r.childNodes.length ? r.childNodes : [new TextNode(node, this)];
        }
        return [];
      }).flat();
      const idx = parent.childNodes.findIndex((child) => {
        return child === this;
      });
      resetParent([this], null);
      parent.childNodes = [
        ...parent.childNodes.slice(0, idx),
        ...resetParent(content, parent),
        ...parent.childNodes.slice(idx + 1)
      ];
      return this;
    }
    get outerHTML() {
      return this.toString();
    }
    /**
    * Trim element from right (in block) after seeing pattern in a TextNode.
    * @param  {RegExp} pattern pattern to find
    * @return {HTMLElement}    reference to current node
    */
    trimRight(pattern) {
      for (let i = 0; i < this.childNodes.length; i++) {
        const childNode = this.childNodes[i];
        if (childNode.nodeType === 1) childNode.trimRight(pattern);
        else {
          const index = childNode.rawText.search(pattern);
          if (index > -1) {
            childNode.rawText = childNode.rawText.substr(0, index);
            this.childNodes.length = i + 1;
          }
        }
      }
      return this;
    }
    /**
    * Get DOM structure
    * @return {string} structure
    */
    get structure() {
      const res = [];
      let indention = 0;
      function write(str) {
        res.push("  ".repeat(indention) + str);
      }
      function dfs(node) {
        const idStr = node._id ? `#${node._id}` : "";
        const classStr = node.classList.length ? `.${node.classList.value.join(".")}` : "";
        write(`${node.rawTagName}${idStr}${classStr}`);
        indention++;
        node.childNodes.forEach((childNode) => {
          if (childNode.nodeType === 1) dfs(childNode);
          else if (childNode.nodeType === 3) {
            if (!childNode.isWhitespace) write("#text");
          }
        });
        indention--;
      }
      dfs(this);
      return res.join("\n");
    }
    /**
    * Remove whitespaces in this sub tree.
    * @return {HTMLElement} pointer to this
    */
    removeWhitespace() {
      let o = 0;
      this.childNodes.forEach((node) => {
        if (node.nodeType === 3) {
          if (node.isWhitespace) return;
          node.rawText = node.trimmedRawText;
        } else if (node.nodeType === 1) node.removeWhitespace();
        this.childNodes[o++] = node;
      });
      this.childNodes.length = o;
      const attrs = Object.keys(this.rawAttributes).map((key) => {
        const val = this.quoteAttribute(this.rawAttributes[key]);
        if (val === "null" || val === '""') return key;
        return `${key}=${val}`;
      }).join(" ");
      this.rawAttrs = attrs;
      this._rawAttrsSeparator = " ";
      delete this._rawAttrs;
      return this;
    }
    /**
    * Query CSS selector to find matching nodes.
    * @param  {string}         selector Simplified CSS selector
    * @return {HTMLElement[]}  matching elements
    */
    querySelectorAll(selector) {
      return selectAll(selector, this, selectOptions);
    }
    /**
    * Query CSS Selector to find matching node.
    * @param  {string}         selector Simplified CSS selector
    * @return {(HTMLElement|null)}    matching node
    */
    querySelector(selector) {
      const query = _compileUnsafe(selector, selectOptions, this);
      const elems = prepareContext(this, matcher, query.shouldTestNextSiblings);
      return matcher.findOne(query, elems);
    }
    /**
    * Tests whether the node matches a given CSS selector.
    * @param  {string}   selector Simplified CSS selector
    * @return {boolean}
    */
    matches(selector) {
      return is(this, selector, selectOptions);
    }
    /**
    * find elements by their tagName
    * @param {string} tagName the tagName of the elements to select
    */
    getElementsByTagName(tagName) {
      const upperCasedTagName = tagName.toUpperCase();
      const re = [];
      const stack = [];
      let currentNodeReference = this;
      let index = 0;
      while (index !== void 0) {
        let child;
        do
          child = currentNodeReference.childNodes[index++];
        while (index < currentNodeReference.childNodes.length && child === void 0);
        if (child === void 0) {
          currentNodeReference = currentNodeReference.parentNode;
          index = stack.pop();
          continue;
        }
        if (child.nodeType === 1) {
          if (tagName === "*" || child.tagName === upperCasedTagName) re.push(child);
          if (child.childNodes.length > 0) {
            stack.push(index);
            currentNodeReference = child;
            index = 0;
          }
        }
      }
      return re;
    }
    /**
    * find element by it's id
    * @param {string} id the id of the element to select
    * @returns {HTMLElement | null} the element with the given id or null if not found
    */
    getElementById(id) {
      const stack = [];
      let currentNodeReference = this;
      let index = 0;
      while (index !== void 0) {
        let child;
        do
          child = currentNodeReference.childNodes[index++];
        while (index < currentNodeReference.childNodes.length && child === void 0);
        if (child === void 0) {
          currentNodeReference = currentNodeReference.parentNode;
          index = stack.pop();
          continue;
        }
        if (child.nodeType === 1) {
          if (child._id === id) return child;
          if (child.childNodes.length > 0) {
            stack.push(index);
            currentNodeReference = child;
            index = 0;
          }
        }
      }
      return null;
    }
    /**
    * traverses the Element and its parents (heading toward the document root) until it finds a node that matches the provided selector string. Will return itself or the matching ancestor. If no such element exists, it returns null.
    * @param selector a DOMString containing a selector list
    * @returns {HTMLElement | null} the element with the given id or null if not found
    */
    closest(selector) {
      const mapChild = /* @__PURE__ */ new Map();
      let el = this;
      let old = null;
      while (el) {
        mapChild.set(el, old);
        old = el;
        el = el.parentNode;
      }
      el = this;
      while (el) {
        const e = selectOne(selector, el, _objectSpread2(_objectSpread2({}, selectOptions), {}, { adapter: _objectSpread2(_objectSpread2({}, matcher), {}, {
          getChildren(node) {
            const child = mapChild.get(node);
            return child ? [child] : [];
          },
          getSiblings(node) {
            return [node];
          }
        }) }));
        if (e) return e;
        el = el.parentNode;
      }
      return null;
    }
    /**
    * Append a child node to childNodes
    * @param  {Node} node node to append
    * @return {Node}      node appended
    */
    appendChild(node) {
      this.append(node);
      return node;
    }
    /**
    * Get attributes
    * @access private
    * @return {Object} parsed and unescaped attributes
    */
    get attrs() {
      if (this._attrs) return this._attrs;
      this._attrs = {};
      const attrs = this.rawAttributes;
      for (const key in attrs) {
        const val = attrs[key] || "";
        this._attrs[key.toLowerCase()] = decodeAttribute(val);
      }
      return this._attrs;
    }
    get attributes() {
      const ret_attrs = {};
      const attrs = this.rawAttributes;
      for (const key in attrs) ret_attrs[key] = decodeAttribute(attrs[key] || "");
      return ret_attrs;
    }
    /**
    * Get escaped (as-is) attributes
    * @return {Object} parsed attributes
    */
    get rawAttributes() {
      if (this._rawAttrs) return this._rawAttrs;
      const attrs = {};
      if (this.rawAttrs) {
        const re = /(=[^\t\n\f\r />=]*|[^\t\n\f\r />=]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*((?:'[^']*')|(?:"[^"]*")|[^\t\n\f\r ]*))?/g;
        const names = /* @__PURE__ */ new Set();
        let match;
        while (match = re.exec(this.rawAttrs)) {
          const key = match[1];
          if (key === "__proto__") continue;
          const name = /[A-Z]/.test(key) ? key.replace(/[A-Z]+/g, (c) => c.toLowerCase()) : key;
          if (names.has(name)) continue;
          names.add(name);
          let val = match[2] || null;
          if (val && (val[0] === `'` || val[0] === `"`)) val = val.slice(1, val.length - 1);
          attrs[key] = val;
        }
      }
      this._rawAttrs = attrs;
      return attrs;
    }
    removeAttribute(key) {
      const k2 = key.toLowerCase();
      const attrs = this.rawAttributes;
      for (const k of Object.keys(attrs)) if (k.toLowerCase() === k2) delete attrs[k];
      if (this._attrs) delete this._attrs[k2];
      this._rawAttrsSeparator = " ";
      this.rawAttrs = Object.keys(attrs).map((name) => {
        const val = this.quoteAttribute(attrs[name]);
        if (val === "null" || val === '""') return name;
        return `${name}=${val}`;
      }).join(" ");
      if (k2 === "id") this._id = "";
      if (key.toLowerCase() === "class") this.syncClassList();
      return this;
    }
    /**
    * Rebuild classList from the current class attribute
    */
    syncClassList() {
      const attrs = this.rawAttributes;
      const key = Object.keys(attrs).find((k) => k.toLowerCase() === "class");
      const value = key ? decodeAttribute(attrs[key] || "") : "";
      this.classList._reset(splitClassNames(value));
    }
    hasAttribute(key) {
      return hasOwn(this.attrs, key.toLowerCase());
    }
    /**
    * Get an attribute
    * @return {string | undefined} value of the attribute; or undefined if not exist
    */
    getAttribute(key) {
      const k = key.toLowerCase();
      return hasOwn(this.attrs, k) ? this.attrs[k] : void 0;
    }
    /**
    * Set an attribute value to the HTMLElement
    * @param {string} key The attribute name
    * @param {string} value The value to set, or null / undefined to remove an attribute
    */
    setAttribute(key, value) {
      if (arguments.length < 2) throw new Error("Failed to execute 'setAttribute' on 'Element'");
      const k2 = key.toLowerCase();
      const attrs = this.rawAttributes;
      for (const k in attrs) if (k.toLowerCase() === k2) {
        key = k;
        break;
      }
      attrs[key] = String(value);
      if (this._attrs) this._attrs[k2] = decodeAttribute(attrs[key]);
      this._rawAttrsSeparator = " ";
      this.rawAttrs = Object.keys(attrs).map((name) => {
        const val = this.quoteAttribute(attrs[name]);
        if (val === "null" || val === '""') return name;
        return `${name}=${val}`;
      }).join(" ");
      if (k2 === "id") this._id = value;
      if (k2 === "class") this.syncClassList();
      return this;
    }
    /**
    * Replace all the attributes of the HTMLElement by the provided attributes
    * @param {Attributes} attributes the new attribute set
    */
    setAttributes(attributes) {
      if (this._attrs) delete this._attrs;
      if (this._rawAttrs) delete this._rawAttrs;
      this._rawAttrsSeparator = " ";
      this.rawAttrs = Object.keys(attributes).map((name) => {
        const val = attributes[name];
        if (val === "null" || val === '""') return name;
        return `${name}=${this.quoteAttribute(String(val))}`;
      }).join(" ");
      const idKey = Object.keys(attributes).find((name) => name.toLowerCase() === "id");
      this._id = idKey ? attributes[idKey] : "";
      this.syncClassList();
      return this;
    }
    insertAdjacentHTML(where, html) {
      if (arguments.length < 2) throw new Error("2 arguments required");
      const p = where === "afterbegin" || where === "beforeend" ? parseContent(this, html, this._parseOptions) : parse$1(html, this._parseOptions);
      if (where === "afterend") this.after(...p.childNodes);
      else if (where === "afterbegin") this.prepend(...p.childNodes);
      else if (where === "beforeend") this.append(...p.childNodes);
      else if (where === "beforebegin") this.before(...p.childNodes);
      else throw new Error(`The value provided ('${where}') is not one of 'beforebegin', 'afterbegin', 'beforeend', or 'afterend'`);
      return this;
    }
    /** Prepend nodes or strings to this node's children. */
    prepend(...insertable) {
      const nodes = resolveInsertable(insertable);
      resetParent(nodes, this);
      this.childNodes.unshift(...nodes);
    }
    /** Append nodes or strings to this node's children. */
    append(...insertable) {
      const nodes = resolveInsertable(insertable);
      resetParent(nodes, this);
      this.childNodes.push(...nodes);
    }
    /** Insert nodes or strings before this node. */
    before(...insertable) {
      if (!this.parentNode) return;
      const nodes = resolveInsertable(insertable);
      const siblings = this.parentNode.childNodes;
      resetParent(nodes, this.parentNode);
      siblings.splice(siblings.indexOf(this), 0, ...nodes);
    }
    /** Insert nodes or strings after this node. */
    after(...insertable) {
      if (!this.parentNode) return;
      const nodes = resolveInsertable(insertable);
      const siblings = this.parentNode.childNodes;
      resetParent(nodes, this.parentNode);
      siblings.splice(siblings.indexOf(this) + 1, 0, ...nodes);
    }
    get nextSibling() {
      if (this.parentNode) {
        const children = this.parentNode.childNodes;
        let i = 0;
        while (i < children.length) {
          const child = children[i++];
          if (this === child) return children[i] || null;
        }
        return null;
      }
    }
    get nextElementSibling() {
      if (this.parentNode) {
        const children = this.parentNode.childNodes;
        let i = 0;
        let find2 = false;
        while (i < children.length) {
          const child = children[i++];
          if (find2) {
            if (child instanceof HTMLElement2) return child || null;
          } else if (this === child) find2 = true;
        }
        return null;
      }
    }
    get previousSibling() {
      if (this.parentNode) {
        const children = this.parentNode.childNodes;
        let i = children.length;
        while (i > 0) {
          const child = children[--i];
          if (this === child) return children[i - 1] || null;
        }
        return null;
      }
    }
    get previousElementSibling() {
      if (this.parentNode) {
        const children = this.parentNode.childNodes;
        let i = children.length;
        let find2 = false;
        while (i > 0) {
          const child = children[--i];
          if (find2) {
            if (child instanceof HTMLElement2) return child || null;
          } else if (this === child) find2 = true;
        }
        return null;
      }
    }
    /** Get all childNodes of type {@link HTMLElement}. */
    get children() {
      const children = [];
      for (const childNode of this.childNodes) if (childNode instanceof HTMLElement2) children.push(childNode);
      return children;
    }
    /**
    * Get the first child node.
    * @return The first child or undefined if none exists.
    */
    get firstChild() {
      return this.childNodes[0];
    }
    /**
    * Get the first child node of type {@link HTMLElement}.
    * @return The first child element or undefined if none exists.
    */
    get firstElementChild() {
      return this.children[0];
    }
    /**
    * Get the last child node.
    * @return The last child or undefined if none exists.
    */
    get lastChild() {
      return arr_back(this.childNodes);
    }
    /**
    * Get the last child node of type {@link HTMLElement}.
    * @return The last child element or undefined if none exists.
    */
    get lastElementChild() {
      return this.children[this.children.length - 1];
    }
    get childElementCount() {
      return this.children.length;
    }
    get classNames() {
      return this.classList.toString();
    }
    /** Clone this Node */
    clone() {
      return parse$1(this.toString(), this._parseOptions).firstChild;
    }
  };
  var kMarkupPattern = /<!--(?:-?>|[\s\S]*?--!?>|[\s\S]*)|<(\/?)([a-zA-Z][-.:0-9_a-zA-Z@\xB7\xC0-\xD6\xD8-\xF6\u00F8-\u03A1\u03A3-\u03D9\u03DB-\u03EF\u03F7-\u03FF\u0400-\u04FF\u0500-\u052F\u1D00-\u1D2B\u1D6B-\u1D77\u1D79-\u1D9A\u1E00-\u1E9B\u1F00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2126\u212A-\u212B\u2132\u214E\u2160-\u2188\u2C60-\u2C7F\uA722-\uA787\uA78B-\uA78E\uA790-\uA7AD\uA7B0-\uA7B7\uA7F7-\uA7FF\uAB30-\uAB5A\uAB5C-\uAB5F\uAB64-\uAB65\uFB00-\uFB06\uFB13-\uFB17\uFF21-\uFF3A\uFF41-\uFF5A\x37F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]*)((?:\s+[^>]*?(?:(?:'[^']*')|(?:"[^"]*"))?)*)\s*(\/?)>/gu;
  var kMarkupPatternWithCDATA = /<!--(?:-?>|[\s\S]*?--!?>|[\s\S]*)|<!\[CDATA\[(?:[\s\S]*?\]\]>|[\s\S]*)|<(\/?)([a-zA-Z][-.:0-9_a-zA-Z@\xB7\xC0-\xD6\xD8-\xF6\u00F8-\u03A1\u03A3-\u03D9\u03DB-\u03EF\u03F7-\u03FF\u0400-\u04FF\u0500-\u052F\u1D00-\u1D2B\u1D6B-\u1D77\u1D79-\u1D9A\u1E00-\u1E9B\u1F00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2126\u212A-\u212B\u2132\u214E\u2160-\u2188\u2C60-\u2C7F\uA722-\uA787\uA78B-\uA78E\uA790-\uA7AD\uA7B0-\uA7B7\uA7F7-\uA7FF\uAB30-\uAB5A\uAB5C-\uAB5F\uAB64-\uAB65\uFB00-\uFB06\uFB13-\uFB17\uFF21-\uFF3A\uFF41-\uFF5A\x37F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]*)((?:\s+[^>]*?(?:(?:'[^']*')|(?:"[^"]*"))?)*)\s*(\/?)>/gu;
  var kIdOrClassPattern = /(?:^|[\s"'/>])(?:id|class)\s*=/i;
  var kAttributePattern = /(=[^\t\n\f\r />=]*|[^\t\n\f\r />=]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*((?:'[^']*')|(?:"[^"]*")|[^\t\n\f\r ]*))?/g;
  function endsWithUnquotedValue(attributes) {
    let last = null;
    for (let attMatch; attMatch = kAttributePattern.exec(attributes); ) last = attMatch;
    if (!last || last.index + last[0].length !== attributes.length) return false;
    const val = last[2];
    return val !== void 0 && val[0] !== `'` && val[0] !== `"`;
  }
  var kClosesParagraph = {
    address: true,
    article: true,
    aside: true,
    blockquote: true,
    details: true,
    dialog: true,
    div: true,
    dl: true,
    fieldset: true,
    figcaption: true,
    figure: true,
    footer: true,
    form: true,
    h1: true,
    h2: true,
    h3: true,
    h4: true,
    h5: true,
    h6: true,
    header: true,
    hgroup: true,
    hr: true,
    main: true,
    menu: true,
    nav: true,
    ol: true,
    p: true,
    pre: true,
    search: true,
    section: true,
    ul: true,
    ADDRESS: true,
    ARTICLE: true,
    ASIDE: true,
    BLOCKQUOTE: true,
    DETAILS: true,
    DIALOG: true,
    DIV: true,
    DL: true,
    FIELDSET: true,
    FIGCAPTION: true,
    FIGURE: true,
    FOOTER: true,
    FORM: true,
    H1: true,
    H2: true,
    H3: true,
    H4: true,
    H5: true,
    H6: true,
    HEADER: true,
    HGROUP: true,
    HR: true,
    MAIN: true,
    MENU: true,
    NAV: true,
    OL: true,
    P: true,
    PRE: true,
    SEARCH: true,
    SECTION: true,
    UL: true,
    li: true,
    dt: true,
    dd: true,
    LI: true,
    DT: true,
    DD: true,
    center: true,
    dir: true,
    listing: true,
    plaintext: true,
    summary: true,
    xmp: true,
    CENTER: true,
    DIR: true,
    LISTING: true,
    PLAINTEXT: true,
    SUMMARY: true,
    XMP: true
  };
  var kClosesHeading = {
    h1: true,
    h2: true,
    h3: true,
    h4: true,
    h5: true,
    h6: true,
    H1: true,
    H2: true,
    H3: true,
    H4: true,
    H5: true,
    H6: true
  };
  var kElementsClosedByOpening = {
    li: {
      li: true,
      LI: true
    },
    LI: {
      li: true,
      LI: true
    },
    p: kClosesParagraph,
    P: kClosesParagraph,
    b: {
      div: true,
      DIV: true
    },
    B: {
      div: true,
      DIV: true
    },
    td: {
      td: true,
      th: true,
      tr: true,
      tbody: true,
      tfoot: true,
      TD: true,
      TH: true,
      TR: true,
      TBODY: true,
      TFOOT: true
    },
    TD: {
      td: true,
      th: true,
      tr: true,
      tbody: true,
      tfoot: true,
      TD: true,
      TH: true,
      TR: true,
      TBODY: true,
      TFOOT: true
    },
    th: {
      td: true,
      th: true,
      tr: true,
      tbody: true,
      tfoot: true,
      TD: true,
      TH: true,
      TR: true,
      TBODY: true,
      TFOOT: true
    },
    TH: {
      td: true,
      th: true,
      tr: true,
      tbody: true,
      tfoot: true,
      TD: true,
      TH: true,
      TR: true,
      TBODY: true,
      TFOOT: true
    },
    tr: {
      tr: true,
      tbody: true,
      tfoot: true,
      TR: true,
      TBODY: true,
      TFOOT: true
    },
    TR: {
      tr: true,
      tbody: true,
      tfoot: true,
      TR: true,
      TBODY: true,
      TFOOT: true
    },
    thead: {
      tbody: true,
      tfoot: true,
      TBODY: true,
      TFOOT: true
    },
    THEAD: {
      tbody: true,
      tfoot: true,
      TBODY: true,
      TFOOT: true
    },
    tbody: {
      tbody: true,
      tfoot: true,
      TBODY: true,
      TFOOT: true
    },
    TBODY: {
      tbody: true,
      tfoot: true,
      TBODY: true,
      TFOOT: true
    },
    h1: kClosesHeading,
    H1: kClosesHeading,
    h2: kClosesHeading,
    H2: kClosesHeading,
    h3: kClosesHeading,
    H3: kClosesHeading,
    h4: kClosesHeading,
    H4: kClosesHeading,
    h5: kClosesHeading,
    H5: kClosesHeading,
    h6: kClosesHeading,
    H6: kClosesHeading,
    dt: {
      dt: true,
      dd: true,
      DT: true,
      DD: true
    },
    DT: {
      dt: true,
      dd: true,
      DT: true,
      DD: true
    },
    dd: {
      dt: true,
      dd: true,
      DT: true,
      DD: true
    },
    DD: {
      dt: true,
      dd: true,
      DT: true,
      DD: true
    },
    option: {
      option: true,
      optgroup: true,
      OPTION: true,
      OPTGROUP: true
    },
    OPTION: {
      option: true,
      optgroup: true,
      OPTION: true,
      OPTGROUP: true
    },
    optgroup: {
      optgroup: true,
      OPTGROUP: true
    },
    OPTGROUP: {
      optgroup: true,
      OPTGROUP: true
    },
    rt: {
      rt: true,
      rp: true,
      RT: true,
      RP: true
    },
    RT: {
      rt: true,
      rp: true,
      RT: true,
      RP: true
    },
    rp: {
      rt: true,
      rp: true,
      RT: true,
      RP: true
    },
    RP: {
      rt: true,
      rp: true,
      RT: true,
      RP: true
    }
  };
  var kElementsClosedByClosing = {
    li: {
      ul: true,
      ol: true,
      UL: true,
      OL: true
    },
    LI: {
      ul: true,
      ol: true,
      UL: true,
      OL: true
    },
    a: {
      div: true,
      DIV: true
    },
    A: {
      div: true,
      DIV: true
    },
    b: {
      div: true,
      DIV: true
    },
    B: {
      div: true,
      DIV: true
    },
    i: {
      div: true,
      DIV: true
    },
    I: {
      div: true,
      DIV: true
    },
    p: {
      div: true,
      DIV: true
    },
    P: {
      div: true,
      DIV: true
    },
    td: {
      tr: true,
      table: true,
      thead: true,
      tbody: true,
      tfoot: true,
      TR: true,
      TABLE: true,
      THEAD: true,
      TBODY: true,
      TFOOT: true
    },
    TD: {
      tr: true,
      table: true,
      thead: true,
      tbody: true,
      tfoot: true,
      TR: true,
      TABLE: true,
      THEAD: true,
      TBODY: true,
      TFOOT: true
    },
    th: {
      tr: true,
      table: true,
      thead: true,
      tbody: true,
      tfoot: true,
      TR: true,
      TABLE: true,
      THEAD: true,
      TBODY: true,
      TFOOT: true
    },
    TH: {
      tr: true,
      table: true,
      thead: true,
      tbody: true,
      tfoot: true,
      TR: true,
      TABLE: true,
      THEAD: true,
      TBODY: true,
      TFOOT: true
    },
    tr: {
      table: true,
      thead: true,
      tbody: true,
      tfoot: true,
      TABLE: true,
      THEAD: true,
      TBODY: true,
      TFOOT: true
    },
    TR: {
      table: true,
      thead: true,
      tbody: true,
      tfoot: true,
      TABLE: true,
      THEAD: true,
      TBODY: true,
      TFOOT: true
    },
    tbody: {
      table: true,
      TABLE: true
    },
    TBODY: {
      table: true,
      TABLE: true
    },
    tfoot: {
      table: true,
      TABLE: true
    },
    TFOOT: {
      table: true,
      TABLE: true
    },
    dt: {
      dl: true,
      body: true,
      html: true,
      DL: true,
      BODY: true,
      HTML: true
    },
    DT: {
      dl: true,
      body: true,
      html: true,
      DL: true,
      BODY: true,
      HTML: true
    },
    dd: {
      dl: true,
      body: true,
      html: true,
      DL: true,
      BODY: true,
      HTML: true
    },
    DD: {
      dl: true,
      body: true,
      html: true,
      DL: true,
      BODY: true,
      HTML: true
    },
    option: {
      select: true,
      optgroup: true,
      datalist: true,
      SELECT: true,
      OPTGROUP: true,
      DATALIST: true
    },
    OPTION: {
      select: true,
      optgroup: true,
      datalist: true,
      SELECT: true,
      OPTGROUP: true,
      DATALIST: true
    },
    optgroup: {
      select: true,
      SELECT: true
    },
    OPTGROUP: {
      select: true,
      SELECT: true
    },
    rt: {
      ruby: true,
      RUBY: true
    },
    RT: {
      ruby: true,
      RUBY: true
    },
    rp: {
      ruby: true,
      RUBY: true
    },
    RP: {
      ruby: true,
      RUBY: true
    }
  };
  var kElementsClosedByClosingExcept = { p: {
    a: true,
    audio: true,
    del: true,
    ins: true,
    map: true,
    noscript: true,
    video: true
  } };
  var frameflag = "documentfragmentcontainer";
  var kDefaultBlockTextElements = /^(?:script|noscript|style|pre|textarea|title|iframe|xmp|noembed|noframes)$/i;
  var kPlaintextElement = /^plaintext$/i;
  var kWhitespace = /^\s$/;
  var kElementsKeptAtEOF = /* @__PURE__ */ new Set([
    "plaintext",
    "textarea",
    "title",
    "iframe",
    "xmp",
    "noembed",
    "noframes",
    "script",
    "style",
    "noscript",
    "template",
    "math",
    "svg",
    "frameset"
  ]);
  function matchesTagName(openTag, tagName) {
    if (openTag === tagName) return true;
    if (!openTag || openTag.length !== tagName.length) return false;
    for (let i = 0; i < tagName.length; i++) {
      const open = openTag.charCodeAt(i);
      const close = tagName.charCodeAt(i);
      const lowerOpen = open | 32;
      if (open !== close && (lowerOpen !== (close | 32) || lowerOpen < 97 || lowerOpen > 122)) return false;
    }
    return true;
  }
  function findBlockTextClose(data, tagName, start) {
    let closeIndex = data.indexOf("</", start);
    while (closeIndex !== -1) {
      let offset = 0;
      while (offset < tagName.length) {
        let charCode = data.charCodeAt(closeIndex + 2 + offset);
        if (charCode >= 65 && charCode <= 90) charCode += 32;
        if (charCode !== tagName.charCodeAt(offset)) break;
        offset++;
      }
      const delimiter = data.charAt(closeIndex + 2 + tagName.length);
      if (offset === tagName.length && (delimiter === "/" || delimiter === ">" || kWhitespace.test(delimiter))) return closeIndex;
      closeIndex = data.indexOf("</", closeIndex + 2);
    }
    return -1;
  }
  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function base_parse(data, options = {}) {
    var _options$voidTag, _options$voidTag2;
    const voidTag = new VoidTag(options === null || options === void 0 || (_options$voidTag = options.voidTag) === null || _options$voidTag === void 0 ? void 0 : _options$voidTag.closingSlash, options === null || options === void 0 || (_options$voidTag2 = options.voidTag) === null || _options$voidTag2 === void 0 ? void 0 : _options$voidTag2.tags);
    const hasCDATA = data.includes("<![CDATA[");
    let markupPattern = hasCDATA ? kMarkupPatternWithCDATA : kMarkupPattern;
    const configuredBlockTextElements = options.blockTextElements;
    const kBlockTextElements = configuredBlockTextElements ? new RegExp(`^(?:${Object.keys(configuredBlockTextElements).map(escapeRegExp).join("|")})$`, "i") : kDefaultBlockTextElements;
    const kIgnoreElements = configuredBlockTextElements ? new Set(Object.keys(configuredBlockTextElements).filter((tag) => configuredBlockTextElements[tag]).map((tag) => tag.toLowerCase())) : void 0;
    function element_should_be_ignore(tag) {
      return !kIgnoreElements || kIgnoreElements.has(tag);
    }
    function is_block_text_element(tag) {
      return kBlockTextElements.test(tag);
    }
    const createRange = (startPos, endPos) => [startPos - frameFlagOffset, endPos - frameFlagOffset];
    const root = new HTMLElement(null, {}, "", null, [0, data.length], voidTag, options);
    let currentParent = root;
    const stack = [root];
    let lastTextPos = -1;
    let noNestedTagIndex = void 0;
    let match;
    data = `<${frameflag}>${data}</${frameflag}>`;
    const { lowerCaseTagName, fixNestedATags } = options;
    const dataEndPos = data.length - 28;
    const frameFlagOffset = 27;
    markupPattern.lastIndex = 0;
    while (match = markupPattern.exec(data)) {
      let { 0: matchText, 1: leadingSlash, 2: tagName, 3: attributes, 4: closingSlash } = match;
      const matchLength = matchText.length;
      const tagStartPos = markupPattern.lastIndex - matchLength;
      const tagEndPos = markupPattern.lastIndex;
      if (tagEndPos === data.length && matchText.startsWith("<![CDATA[")) {
        markupPattern = kMarkupPattern;
        markupPattern.lastIndex = tagStartPos + 1;
        continue;
      }
      if (closingSlash && !leadingSlash && !voidTag.isVoidElement(tagName) && endsWithUnquotedValue(attributes)) {
        attributes += closingSlash;
        closingSlash = "";
      }
      if (lastTextPos > -1) {
        if (lastTextPos + matchLength < tagEndPos) {
          const text = data.substring(lastTextPos, tagStartPos);
          currentParent.appendChild(new TextNode(text, null, createRange(lastTextPos, tagStartPos)));
        }
      }
      lastTextPos = markupPattern.lastIndex;
      if (hasCDATA && matchText.startsWith("<![CDATA[")) {
        currentParent.appendChild(new TextNode(matchText, null, createRange(tagStartPos, tagEndPos)));
        continue;
      }
      if (tagName === frameflag) continue;
      if (matchText[1] === "!") {
        if (options.comment) {
          const closed = tagEndPos < data.length;
          const text = closed ? matchText.slice(4, matchText.endsWith("--!>") ? -4 : -3) : data.substring(tagStartPos + 4, dataEndPos).replace(/(?:--!?|-)$/, "");
          currentParent.appendChild(new CommentNode(text, null, createRange(tagStartPos, closed ? tagEndPos : dataEndPos)));
        }
        continue;
      }
      if (lowerCaseTagName) tagName = tagName.toLowerCase();
      if (!leadingSlash) {
        const attrs = {};
        if (kIdOrClassPattern.test(attributes)) for (let attMatch; attMatch = kAttributePattern.exec(attributes); ) {
          const { 1: key, 2: val } = attMatch;
          if (key.length !== 2 && key.length !== 5) continue;
          const name = key.toLowerCase();
          if ((name === "id" || name === "class") && !hasOwn(attrs, name)) {
            const value = val !== void 0 && (val[0] === `'` || val[0] === `"`) ? val.slice(1, val.length - 1) : val || "";
            attrs[name] = value.includes("&") ? decodeAttribute(value) : value;
          }
        }
        if (!closingSlash && !options.preserveTagNesting) {
          var _kElementsClosedByOpe;
          while ((_kElementsClosedByOpe = kElementsClosedByOpening[currentParent.rawTagName]) === null || _kElementsClosedByOpe === void 0 ? void 0 : _kElementsClosedByOpe[tagName]) {
            stack.pop();
            currentParent = arr_back(stack);
          }
        }
        if (fixNestedATags && (tagName === "a" || tagName === "A")) {
          if (noNestedTagIndex !== void 0) {
            stack.splice(noNestedTagIndex);
            currentParent = arr_back(stack);
          }
          noNestedTagIndex = stack.length;
        }
        const tagEndPos2 = markupPattern.lastIndex;
        const tagStartPos2 = tagEndPos2 - matchLength;
        const element = new HTMLElement(tagName, attrs, attributes.slice(1), null, createRange(tagStartPos2, tagEndPos2), voidTag, options);
        if (attributes && attributes[0] !== " ") element._rawAttrsSeparator = attributes[0];
        currentParent = currentParent.appendChild(element);
        stack.push(currentParent);
        if (kPlaintextElement.test(tagName)) {
          const text = data.substring(tagEndPos2, dataEndPos);
          if (text.length > 0) currentParent.appendChild(new TextNode(text, null, createRange(tagEndPos2, dataEndPos)));
          lastTextPos = markupPattern.lastIndex = data.length + 1;
        } else if (is_block_text_element(tagName)) {
          const normalizedTagName = lowerCaseTagName ? tagName : tagName.toLowerCase();
          const closeIndex = findBlockTextClose(data, normalizedTagName, markupPattern.lastIndex);
          const closeTagEnd = closeIndex === -1 ? -1 : data.indexOf(">", closeIndex) + 1;
          const textEndPos = closeIndex === -1 || closeTagEnd === 0 ? dataEndPos : closeIndex;
          if (element_should_be_ignore(normalizedTagName)) {
            const text = data.substring(tagEndPos2, textEndPos);
            if (text.length > 0) currentParent.appendChild(new TextNode(text, null, createRange(tagEndPos2, textEndPos)));
          }
          if (closeIndex === -1 || closeTagEnd === 0) lastTextPos = markupPattern.lastIndex = data.length + 1;
          else {
            lastTextPos = markupPattern.lastIndex = closeTagEnd;
            leadingSlash = "/";
          }
        }
      }
      if (leadingSlash || closingSlash || voidTag.isVoidElement(tagName)) while (true) {
        if (noNestedTagIndex != null && (tagName === "a" || tagName === "A")) noNestedTagIndex = void 0;
        if (matchesTagName(currentParent.rawTagName, tagName)) {
          currentParent.range[1] = createRange(-1, Math.max(lastTextPos, tagEndPos))[1];
          stack.pop();
          currentParent = arr_back(stack);
          break;
        } else {
          const parentTagName = currentParent.tagName;
          if (kElementsClosedByClosing[parentTagName]) {
            if (kElementsClosedByClosing[parentTagName][tagName]) {
              stack.pop();
              currentParent = arr_back(stack);
              continue;
            }
          }
          const openTag = currentParent.rawTagName ? currentParent.rawTagName.toLowerCase() : "";
          if (kElementsClosedByClosingExcept[openTag]) {
            const closingTag = tagName.toLowerCase();
            if (stack.length > 1) {
              const possibleContainer = stack[stack.length - 2];
              if (possibleContainer && possibleContainer.rawTagName && possibleContainer.rawTagName.toLowerCase() === closingTag && !kElementsClosedByClosingExcept[openTag][closingTag]) {
                currentParent.range[1] = createRange(-1, Math.max(lastTextPos, tagEndPos))[1];
                stack.pop();
                currentParent = arr_back(stack);
                continue;
              }
            }
          }
          if (options.closeAllByClosing === true) {
            let i;
            for (i = stack.length - 2; i >= 0; i--) if (matchesTagName(stack[i].rawTagName, tagName)) break;
            if (i >= 0) {
              while (stack.length > i) {
                currentParent.range[1] = createRange(-1, Math.max(lastTextPos, tagEndPos))[1];
                stack.pop();
                currentParent = arr_back(stack);
              }
              continue;
            }
          }
          break;
        }
      }
    }
    return stack;
  }
  function parse$1(data, options = {}) {
    const stack = base_parse(data, options);
    const [root] = stack;
    while (stack.length > 1) {
      const last = stack.pop();
      const oneBefore = arr_back(stack);
      if (last && kElementsKeptAtEOF.has(options.lowerCaseTagName ? last.rawTagName : last.rawTagName.toLowerCase())) continue;
      if (last.parentNode && last.parentNode.parentNode) {
        if (last.parentNode === oneBefore && last.tagName === oneBefore.tagName) {
          if (options.parseNoneClosedTags !== true) {
            oneBefore.removeChild(last);
            reparentChildren(last, oneBefore.parentNode);
            stack.pop();
          }
        } else if (options.parseNoneClosedTags !== true) {
          oneBefore.removeChild(last);
          reparentChildren(last, oneBefore);
        }
      }
    }
    return root;
  }
  function parseContent(el, content, options) {
    const blockTextTags = options.blockTextElements && Object.keys(options.blockTextElements);
    if (!isRawTextElement(el) || blockTextTags && !blockTextTags.some((tag) => tag.toLowerCase() === el.localName)) return parse$1(content, options);
    const root = new HTMLElement(null, {});
    if (content) root.append(content);
    return root;
  }
  function reparentChildren(source, parent) {
    const children = source.childNodes;
    source.childNodes = [];
    for (const child of children) {
      child.parentNode = null;
      parent.appendChild(child);
    }
  }
  function resolveInsertable(insertable) {
    return insertable.map((val) => {
      if (typeof val === "string") return new TextNode(val);
      val.remove();
      return val;
    });
  }
  function resetParent(nodes, parent) {
    return nodes.map((node) => {
      node.parentNode = parent;
      return node;
    });
  }
  function valid(data, options = {}) {
    const stack = base_parse(data, options);
    return Boolean(stack.length === 1);
  }
  function parse(data, options = {}) {
    return parse$1(data, options);
  }
  parse.parse = parse$1;
  parse.HTMLElement = HTMLElement;
  parse.CommentNode = CommentNode;
  parse.valid = valid;
  parse.Node = Node;
  parse.TextNode = TextNode;
  parse.NodeType = NodeType;

  // src/customSources.ts
  var CUSTOM_ID_PREFIX = "cs:";
  var SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var SELECTOR_FIELDS = [
    "itemSelector",
    "titleSelector",
    "linkSelector",
    "posterSelector",
    "descriptionSelector",
    "yearSelector",
    "streamSelector"
  ];
  var MAX_SELECTOR_LENGTH = 200;
  var MAX_REGEX_LENGTH = 500;
  var MAX_PAGE_BYTES = 2 * 1024 * 1024;
  var DEFAULT_TIMEOUT_MS = 15e3;
  var DEFAULT_CACHE_TTL_MS = 5 * 6e4;
  var MAX_STREAMS = 20;
  var VIDEO_EXTENSIONS = /* @__PURE__ */ new Set(["mp4", "m4v", "webm", "mkv", "mov", "ogv", "avi", "mpg", "mpeg", "ts", "m3u8", "mpd"]);
  var ATTRIBUTE_ORDER = ["src", "href", "data-src", "data-file", "data-video", "data-url", "data-mp4", "data-hd", "content"];
  var CustomSourceError = class extends Error {
    constructor(message, code) {
      super(message);
      this.code = code;
      this.name = "CustomSourceError";
    }
    code;
  };
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function errorMessage2(e) {
    return e instanceof Error ? e.message : String(e);
  }
  function plainText(value, maxLength) {
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
  }
  function slugifySourceId(name) {
    const slug = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36).replace(/-+$/g, "");
    return slug || "page";
  }
  function expandUrlTemplate(template) {
    const names = [...template.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
    for (const name of names) {
      if (name !== "search" && name !== "page") {
        throw new CustomSourceError(`unknown placeholder {${name}} in the page URL (only {search} and {page} are supported)`, "invalid");
      }
    }
    return template.replace(/\{search\}/g, "test").replace(/\{page\}/g, "1");
  }
  function validateHttpUrl(value, label) {
    let url;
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
  function validateSelectors(selector, field) {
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
  function normalizeSource(input, options = {}) {
    if (!isRecord(input)) throw new CustomSourceError("a source must be a JSON object", "invalid");
    const name = plainText(input.name, 64);
    if (!name) throw new CustomSourceError('a source needs a "name"', "invalid");
    const nameForId = typeof input.name === "string" ? input.name : name;
    let id = options.id ?? (typeof input.id === "string" ? input.id.trim() : "");
    if (!id) id = slugifySourceId(nameForId);
    if (!SOURCE_ID_PATTERN.test(id)) {
      throw new CustomSourceError('"id" must be 1-40 lowercase letters, digits or hyphens and start with a letter or digit', "invalid");
    }
    const type = input.type === void 0 || input.type === "" ? "movie" : input.type;
    if (type !== "movie") throw new CustomSourceError('"type" must be "movie" (series are not supported for custom pages yet)', "invalid");
    const rawUrl = typeof input.url === "string" ? input.url.trim() : "";
    if (!rawUrl) throw new CustomSourceError('a source needs a "url"', "invalid");
    if (rawUrl.length > 2048) throw new CustomSourceError('"url" is too long', "invalid");
    if (/[\u0000-\u001f\u007f]/.test(rawUrl)) throw new CustomSourceError('"url" must not contain control characters', "invalid");
    const schemeEnd = rawUrl.indexOf("://");
    const hostPart = (schemeEnd >= 0 ? rawUrl.slice(schemeEnd + 3) : rawUrl).split(/[/?#]/)[0] ?? "";
    if (/[{}]/.test(hostPart)) throw new CustomSourceError("placeholders may only be used in the URL path or query", "invalid");
    validateHttpUrl(expandUrlTemplate(rawUrl), '"url"');
    const source = { id, name, type: "movie", url: rawUrl };
    for (const field of SELECTOR_FIELDS) {
      const raw = input[field];
      if (raw === void 0 || raw === null || raw === "") continue;
      if (typeof raw !== "string") throw new CustomSourceError(`"${field}" must be a CSS selector string`, "invalid");
      const value = raw.trim();
      if (!value) continue;
      source[field] = validateSelectors(value, field);
    }
    if (input.streamAttribute !== void 0 && input.streamAttribute !== null && input.streamAttribute !== "") {
      if (typeof input.streamAttribute !== "string") throw new CustomSourceError('"streamAttribute" must be a string', "invalid");
      const attribute = input.streamAttribute.trim().toLowerCase();
      if (!/^[a-z][a-z0-9:-]{0,30}$/.test(attribute)) {
        throw new CustomSourceError('"streamAttribute" is not a valid attribute name', "invalid");
      }
      source.streamAttribute = attribute;
    }
    if (input.streamRegex !== void 0 && input.streamRegex !== null && input.streamRegex !== "") {
      if (typeof input.streamRegex !== "string") throw new CustomSourceError('"streamRegex" must be a regular expression string', "invalid");
      const regex = input.streamRegex.trim();
      if (regex.length > MAX_REGEX_LENGTH) throw new CustomSourceError(`"streamRegex" is too long (at most ${MAX_REGEX_LENGTH} characters)`, "invalid");
      if (/[\u0000-\u001f\u007f]/.test(regex)) throw new CustomSourceError('"streamRegex" must not contain control characters', "invalid");
      try {
        new RegExp(regex, "gi");
      } catch (e) {
        throw new CustomSourceError(`"streamRegex" is not a valid regular expression: ${errorMessage2(e)}`, "invalid");
      }
      source.streamRegex = regex;
    }
    return source;
  }
  function customItemId(sourceId, pageUrl) {
    return `${CUSTOM_ID_PREFIX}${sourceId}:${Buffer.from(pageUrl, "utf8").toString("base64url")}`;
  }
  function parseCustomItemId(itemId) {
    if (!itemId.startsWith(CUSTOM_ID_PREFIX)) return null;
    const rest = itemId.slice(CUSTOM_ID_PREFIX.length);
    const colon = rest.indexOf(":");
    if (colon <= 0) return null;
    const sourceId = rest.slice(0, colon);
    const encoded = rest.slice(colon + 1);
    if (!SOURCE_ID_PATTERN.test(sourceId) || !encoded) return null;
    let pageUrl;
    try {
      pageUrl = Buffer.from(encoded, "base64url").toString("utf8");
    } catch {
      return null;
    }
    if (!pageUrl) return null;
    return { sourceId, pageUrl };
  }
  function siteKey(url) {
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const port = url.port || (url.protocol === "https:" ? "443" : "80");
    return `${url.protocol}//${host}:${port}`;
  }
  function sourceSiteKey(source) {
    return siteKey(validateHttpUrl(expandUrlTemplate(source.url), '"url"'));
  }
  function pageBelongsToSource(source, pageUrl) {
    let url;
    try {
      url = validateHttpUrl(pageUrl, "item URL");
    } catch {
      return null;
    }
    return siteKey(url) === sourceSiteKey(source) ? url : null;
  }
  function resolveHttpUrl(value, baseUrl) {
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
  function selectAll2(scope, selector) {
    try {
      return scope.querySelectorAll(selector);
    } catch {
      return [];
    }
  }
  function selectOne2(scope, selector) {
    try {
      return scope.querySelector(selector) ?? (scope.matches(selector) ? scope : null);
    } catch {
      return null;
    }
  }
  function metaContent(root, names) {
    for (const name of names) {
      for (const el of selectAll2(root, `meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`)) {
        const content = el.getAttribute("content")?.trim();
        if (content) return content;
      }
    }
    return "";
  }
  function firstText(scope, selectors) {
    for (const selector of selectors) {
      const el = selectOne2(scope, selector);
      const text = el?.text?.trim();
      if (text) return text;
    }
    return "";
  }
  function imageUrlFromElement(el, baseUrl) {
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
  function posterFor(scope, source, pageUrl) {
    if (source.posterSelector) {
      const el = selectOne2(scope, source.posterSelector);
      if (el) {
        const found = imageUrlFromElement(el, pageUrl);
        if (found) return found;
      }
    }
    return null;
  }
  function elementLink(el, source, pageUrl) {
    const anchor = source.linkSelector ? selectOne2(el, source.linkSelector) : el.tagName === "A" && el.getAttribute("href") ? el : selectOne2(el, "a[href]");
    if (!anchor) return null;
    const href = anchor.getAttribute("href") ?? anchor.getAttribute("data-href");
    return resolveHttpUrl(href, pageUrl);
  }
  function itemTitle(el, source, fallback) {
    if (source.titleSelector) {
      const found = selectOne2(el, source.titleSelector)?.text?.trim();
      if (found) return cleanText(found, 160);
    }
    const heading = firstText(el, ["h1", "h2", "h3", "h4", "h5"]);
    if (heading) return cleanText(heading, 160);
    const imgAlt = selectOne2(el, "img[alt]")?.getAttribute("alt")?.trim();
    if (imgAlt) return cleanText(imgAlt, 160);
    const anchorText = firstText(el, ["a"]);
    if (anchorText) return cleanText(anchorText, 160);
    return cleanText(el.text, 160) || cleanText(fallback, 160) || "Untitled";
  }
  function parsePage(html) {
    try {
      return parse(html);
    } catch (e) {
      throw new CustomSourceError(`the page could not be read as HTML: ${errorMessage2(e)}`, "upstream");
    }
  }
  function remember2(cache, key, value, ttlMs, maxEntries) {
    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest !== void 0) cache.delete(oldest);
    }
    cache.set(key, { value, expires: Date.now() + ttlMs });
  }
  function decodeEntities(value) {
    return value.replace(/&amp;|&#0*38;|&#x0*26;/gi, "&").replace(/&quot;|&#0*34;/gi, '"').replace(/&#0*39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\\\//g, "/");
  }
  function isVideoUrl(url) {
    try {
      const path = new URL(url).pathname.toLowerCase();
      return VIDEO_EXTENSIONS.has(extensionOf(path));
    } catch {
      return false;
    }
  }
  function streamFilename(url) {
    const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
    if (!last) return url.hostname || "stream";
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  }
  function buildMetaPreview(source, id, input) {
    const preview2 = {
      id,
      type: "movie",
      name: input.name,
      poster: input.poster ?? "",
      description: input.description || void 0,
      releaseInfo: input.year ? String(input.year) : void 0,
      posterShape: "poster",
      behaviorHints: { defaultVideoId: id }
    };
    if (input.poster) preview2.background = input.poster;
    return preview2;
  }
  function matchSearch(name, description, year, search) {
    const tokens = searchTokens(search).map((t) => t.toLowerCase());
    if (tokens.length === 0) return true;
    const haystack = `${name} ${description} ${year ?? ""}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  }
  function collectStreamCandidates(root, html, source, pageUrl) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (value, hint, checkVideo) => {
      const url = resolveHttpUrl(value, pageUrl);
      if (!url || seen.has(url)) return;
      if (checkVideo && !isVideoUrl(url)) return;
      seen.add(url);
      out.push({ url, hint });
      return out.length >= MAX_STREAMS;
    };
    if (source.streamSelector) {
      for (const el of selectAll2(root, source.streamSelector).slice(0, 1e3)) {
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
      let regex;
      try {
        regex = new RegExp(source.streamRegex, "gi");
      } catch {
        regex = /$^/g;
      }
      for (const text of [html, decodeEntities(html)]) {
        regex.lastIndex = 0;
        let match;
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
      const elements = selectAll2(root, "[src], [href], [data-src], [data-file], [data-video], [data-url]");
      for (const el of elements.slice(0, 4e3)) {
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
        let match;
        while ((match = pattern.exec(text)) !== null) {
          add(match[0], "", true);
          if (out.length >= MAX_STREAMS) break;
        }
        if (out.length >= MAX_STREAMS) break;
      }
    }
    return out;
  }
  function buildCustomStreams(source, candidates) {
    const streams = [];
    const seen = /* @__PURE__ */ new Set();
    for (const candidate of candidates) {
      if (seen.has(candidate.url)) continue;
      seen.add(candidate.url);
      let url;
      try {
        url = new URL(candidate.url);
      } catch {
        continue;
      }
      const filename = streamFilename(url);
      const quality = qualityLabel(void 0, `${filename} ${candidate.hint}`);
      const container = extensionOf(filename);
      streams.push({
        name: `${source.name}
${quality}`,
        title: `${filename}
${quality} \xB7 HTTPS \xB7 ${source.name}`,
        url: candidate.url,
        behaviorHints: {
          filename,
          bingeGroup: `custom-${source.id}-${quality}`
        },
        "x-kinora": {
          kind: "direct",
          quality,
          filename,
          container,
          sourceName: source.name
        }
      });
    }
    return { streams, cacheMaxAge: 300 };
  }
  var CustomSources = class {
    filePath;
    fetchImpl;
    timeoutMs;
    cacheTtlMs;
    pageCache = /* @__PURE__ */ new Map();
    sources = [];
    constructor(options = {}) {
      this.filePath = options.filePath;
      this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
      this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
      this.sources = this.load();
    }
    load() {
      if (!this.filePath || !existsSync(this.filePath)) return [];
      let raw;
      try {
        raw = JSON.parse(readFileSync(this.filePath, "utf8"));
      } catch (e) {
        console.error(`[open-streams] could not read custom sources from ${this.filePath}: ${errorMessage2(e)}`);
        return [];
      }
      const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.sources) ? raw.sources : null;
      if (!list) {
        console.error(`[open-streams] ${this.filePath} has no "sources" list`);
        return [];
      }
      const out = [];
      const seen = /* @__PURE__ */ new Set();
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
          console.error(`[open-streams] ignored an invalid custom source: ${errorMessage2(e)}`);
        }
      }
      return out;
    }
    save() {
      if (!this.filePath) return;
      try {
        mkdirSync(dirname(this.filePath), { recursive: true });
        const temp = `${this.filePath}.tmp-${process.pid}`;
        writeFileSync(temp, `${JSON.stringify({ sources: this.sources }, null, 2)}
`, "utf8");
        renameSync(temp, this.filePath);
      } catch (e) {
        throw new CustomSourceError(`could not save the sources file: ${errorMessage2(e)}`, "upstream");
      }
    }
    list() {
      return this.sources.map((s) => ({ ...s }));
    }
    get(id) {
      return this.sources.find((s) => s.id === id);
    }
    add(input) {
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
    update(id, input) {
      const index = this.sources.findIndex((s) => s.id === id);
      if (index < 0) throw new CustomSourceError(`there is no source with id "${id}"`, "not_found");
      const source = normalizeSource(input, { id });
      this.sources[index] = source;
      this.save();
      return { ...source };
    }
    remove(id) {
      const index = this.sources.findIndex((s) => s.id === id);
      if (index < 0) return false;
      this.sources.splice(index, 1);
      this.save();
      return true;
    }
    async fetchPage(url) {
      if (this.cacheTtlMs > 0) {
        const cached = this.pageCache.get(url);
        if (cached && cached.expires > Date.now()) return cached.value;
      }
      let response;
      try {
        response = await this.fetchImpl(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.5" },
          redirect: "follow",
          signal: AbortSignal.timeout(this.timeoutMs)
        });
      } catch (e) {
        throw new CustomSourceError(`could not reach the page: ${errorMessage2(e)}`, "upstream");
      }
      if (response.status === 404) throw new CustomSourceError("the page answered 404", "not_found");
      if (!response.ok) throw new CustomSourceError(`the page answered ${response.status}`, "upstream");
      const length = Number(response.headers.get("content-length") ?? "");
      if (Number.isFinite(length) && length > MAX_PAGE_BYTES) throw new CustomSourceError("the page is too large to scrape", "upstream");
      let buffer;
      try {
        buffer = await response.arrayBuffer();
      } catch (e) {
        throw new CustomSourceError(`the page could not be read: ${errorMessage2(e)}`, "upstream");
      }
      if (buffer.byteLength > MAX_PAGE_BYTES) throw new CustomSourceError("the page is too large to scrape", "upstream");
      const finalUrl = response.url || url;
      validateHttpUrl(finalUrl, "the page URL");
      const value = { html: new TextDecoder("utf-8").decode(buffer), url: finalUrl };
      if (this.cacheTtlMs > 0) remember2(this.pageCache, url, value, this.cacheTtlMs, 100);
      return value;
    }
    pageUrlFor(source, params) {
      const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
      const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
      const search = (params.search ?? "").trim().slice(0, 100);
      const paged2 = source.url.includes("{page}");
      const page = paged2 ? Math.floor(skip / rows) + 1 : 1;
      const url = source.url.replace(/\{search\}/g, encodeURIComponent(search)).replace(/\{page\}/g, String(page));
      validateHttpUrl(url, '"url"');
      return { url, paged: paged2 };
    }
    async catalog(sourceId, params = {}) {
      const source = this.get(sourceId);
      if (!source) throw new CustomSourceError(`there is no source with id "${sourceId}"`, "not_found");
      return this.scrapeCatalog(source, params);
    }
    async scrapeCatalog(source, params = {}) {
      const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
      const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
      const search = (params.search ?? "").trim().slice(0, 100);
      const { url, paged: paged2 } = this.pageUrlFor(source, { ...params, search, skip, rows });
      const page = await this.fetchPage(url);
      const root = parsePage(page.html);
      const tokensSearch = source.url.includes("{search}") ? "" : search;
      if (!source.itemSelector) {
        const title = (source.titleSelector ? firstText(root, [source.titleSelector]) : "") || metaContent(root, ["og:title", "twitter:title"]) || firstText(root, ["h1", "title"]) || source.name;
        const name = cleanText(title, 160) || source.name;
        const description = cleanText(
          (source.descriptionSelector ? firstText(root, [source.descriptionSelector]) : "") || metaContent(root, ["og:description", "description"]),
          360
        );
        const poster = posterFor(root, source, page.url) ?? resolveHttpUrl(metaContent(root, ["og:image", "twitter:image"]), page.url);
        const yearText = source.yearSelector ? firstText(root, [source.yearSelector]) : "";
        const year = parseYear(yearText) ?? parseYear(`${title} ${description}`);
        if (tokensSearch && !matchSearch(name, description, year ? String(year) : void 0, tokensSearch)) {
          return { metas: [], cacheMaxAge: 300, staleRevalidate: 1800 };
        }
        if (skip > 0) return { metas: [], cacheMaxAge: 300, staleRevalidate: 1800 };
        const id = customItemId(source.id, page.url);
        const meta = buildMetaPreview(source, id, { name, poster, description, year });
        return { metas: [meta], cacheMaxAge: 300, staleRevalidate: 1800 };
      }
      const items = selectAll2(root, source.itemSelector);
      const metas = [];
      const seen = /* @__PURE__ */ new Set();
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
          source.descriptionSelector ? selectOne2(el, source.descriptionSelector)?.text ?? "" : "",
          360
        );
        const poster = posterFor(el, source, page.url) ?? null;
        const yearText = source.yearSelector ? selectOne2(el, source.yearSelector)?.text ?? "" : "";
        const year = parseYear(yearText) ?? parseYear(`${name} ${el.text ?? ""}`);
        if (tokensSearch && !matchSearch(name, description, year ? String(year) : void 0, tokensSearch)) continue;
        seen.add(id);
        metas.push(buildMetaPreview(source, id, { name, poster, description, year }));
      }
      const pageMetas = paged2 ? metas.slice(0, rows) : metas.slice(skip, skip + rows);
      return { metas: pageMetas, cacheMaxAge: 300, staleRevalidate: 1800 };
    }
    resolvePage(source, pageUrl) {
      const parsed = pageBelongsToSource(source, pageUrl);
      if (!parsed) throw new CustomSourceError("the item address is not on this source's page", "invalid");
      return parsed;
    }
    async meta(sourceId, pageUrl) {
      const source = this.get(sourceId);
      if (!source) throw new CustomSourceError(`there is no source with id "${sourceId}"`, "not_found");
      return this.scrapeMeta(source, pageUrl);
    }
    async scrapeMeta(source, pageUrl) {
      this.resolvePage(source, pageUrl);
      const page = await this.fetchPage(pageUrl);
      const resolved = this.resolvePage(source, page.url);
      const root = parsePage(page.html);
      const title = (source.titleSelector ? firstText(root, [source.titleSelector]) : "") || metaContent(root, ["og:title", "twitter:title"]) || firstText(root, ["h1", "title"]) || source.name;
      const name = cleanText(title, 160) || source.name;
      const description = cleanText(
        (source.descriptionSelector ? firstText(root, [source.descriptionSelector]) : "") || metaContent(root, ["og:description", "description"]),
        1800
      ) || `A film from ${source.name}.`;
      const poster = posterFor(root, source, resolved.href) ?? resolveHttpUrl(metaContent(root, ["og:image", "twitter:image"]), resolved.href) ?? "";
      const yearText = source.yearSelector ? firstText(root, [source.yearSelector]) : "";
      const year = parseYear(yearText) ?? parseYear(metaContent(root, ["og:title", "og:description"])) ?? parseYear(name);
      const id = customItemId(source.id, pageUrl);
      const meta = {
        id,
        type: "movie",
        name,
        poster,
        background: poster,
        description,
        releaseInfo: year ? String(year) : void 0,
        externalUrl: resolved.href,
        "x-kinora": {
          sourceName: source.name,
          pageUrl: resolved.href
        }
      };
      return { meta, cacheMaxAge: 300 };
    }
    async metaForItem(itemId) {
      const parsed = parseCustomItemId(itemId);
      if (!parsed) throw new CustomSourceError("unknown custom item id", "invalid");
      return this.meta(parsed.sourceId, parsed.pageUrl);
    }
    async streams(sourceId, pageUrl) {
      const source = this.get(sourceId);
      if (!source) throw new CustomSourceError(`there is no source with id "${sourceId}"`, "not_found");
      return this.scrapeStreams(source, pageUrl);
    }
    async scrapeStreams(source, pageUrl) {
      this.resolvePage(source, pageUrl);
      const page = await this.fetchPage(pageUrl);
      const resolved = this.resolvePage(source, page.url);
      const root = parsePage(page.html);
      const candidates = collectStreamCandidates(root, page.html, source, resolved.href);
      return buildCustomStreams(source, candidates);
    }
    async streamsForItem(itemId) {
      const parsed = parseCustomItemId(itemId);
      if (!parsed) throw new CustomSourceError("unknown custom item id", "invalid");
      return this.streams(parsed.sourceId, parsed.pageUrl);
    }
    async preview(input) {
      const source = normalizeSource(input);
      const catalog = await this.scrapeCatalog(source, { rows: 5 });
      const items = catalog.metas.slice(0, 5);
      let streams = [];
      let streamError;
      const first = items[0];
      if (first) {
        const parsed = parseCustomItemId(first.id);
        if (parsed) {
          try {
            streams = (await this.scrapeStreams(source, parsed.pageUrl)).streams.slice(0, 5);
          } catch (e) {
            streamError = errorMessage2(e);
          }
        }
      }
      return { source, items, streams, ...streamError ? { streamError } : {} };
    }
  };

  // src/magnet.ts
  var BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  var PUBLIC_TRACKERS = [
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://exodus.desync.com:6969/announce",
    "udp://tracker.openbittorrent.com:6969/announce",
    "udp://opentracker.i2p.rocks:6969/announce"
  ];
  function base32ToHex(value) {
    const input = value.toUpperCase();
    let bits = 0;
    let accumulator = 0;
    const bytes = [];
    for (const char of input) {
      const index = BASE32_ALPHABET.indexOf(char);
      if (index < 0) return null;
      accumulator = accumulator << 5 | index;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push(accumulator >>> bits & 255);
      }
    }
    if (bytes.length !== 20) return null;
    return bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function normalizeInfoHash(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (/^[a-f0-9]{40}$/i.test(trimmed)) return trimmed.toLowerCase();
    if (/^[a-z2-7]{32}$/i.test(trimmed)) return base32ToHex(trimmed);
    return null;
  }
  function parseMagnetUri(value) {
    const magnet = value.trim().replace(/&amp;/gi, "&");
    if (!/^magnet:\?/i.test(magnet)) return null;
    const query = magnet.slice(magnet.indexOf("?") + 1);
    let infoHash = null;
    let name;
    for (const part of query.split("&")) {
      const eq = part.indexOf("=");
      if (eq < 0) continue;
      const key = part.slice(0, eq).toLowerCase();
      const raw = part.slice(eq + 1);
      let decoded;
      try {
        decoded = decodeURIComponent(raw.replace(/\+/g, " "));
      } catch {
        decoded = raw.replace(/\+/g, " ");
      }
      if (key === "xt" || key === "xt.1") {
        const match = /^urn:btih:(.+)$/i.exec(decoded);
        if (match) infoHash = normalizeInfoHash(match[1]);
      } else if ((key === "dn" || key === "dn.1") && decoded.trim() && !name) {
        name = decoded.trim().slice(0, 240);
      }
    }
    if (!infoHash) return null;
    return { infoHash, ...name ? { name } : {} };
  }
  function buildMagnetUri(infoHash, name) {
    const hash = infoHash.toLowerCase();
    const params = [`xt=urn:btih:${hash}`];
    if (name?.trim()) params.push(`dn=${encodeURIComponent(name.trim().slice(0, 200))}`);
    for (const tracker of PUBLIC_TRACKERS) params.push(`tr=${encodeURIComponent(tracker)}`);
    return `magnet:?${params.join("&")}`;
  }

  // src/series.ts
  var MAX_EPISODES = 120;
  function stripExtension(name) {
    const base = filenameOf(name);
    const dot = base.lastIndexOf(".");
    return dot > 0 ? base.slice(0, dot) : base;
  }
  function parseEpisodeNumber(text) {
    const sxe = text.match(/\bs(?:eason)?[ ._-]*(\d{1,2})[ ._-]*e(?:p(?:isode)?)?[ ._-]*(\d{1,3})\b/i);
    if (sxe) return valid2(Number(sxe[1]), Number(sxe[2]));
    const season = text.match(/\bseason[ ._-]*(\d{1,2})\b[^0-9]{0,12}\b(?:episode|ep|e)[ ._-]*(\d{1,3})\b/i);
    if (season) return valid2(Number(season[1]), Number(season[2]));
    const nx = text.match(/(?:^|[^0-9])(\d{1,2})x(\d{1,3})(?:[^0-9]|$)/i);
    if (nx) return valid2(Number(nx[1]), Number(nx[2]));
    const ep = text.match(/\b(?:episode|ep)[ ._-]*(\d{1,3})\b/i);
    if (ep) return valid2(1, Number(ep[1]));
    const seasonOnly = text.match(/\bseason[ ._-]*(\d{1,2})\b/i);
    if (seasonOnly) {
      const rest = text.slice((seasonOnly.index ?? 0) + seasonOnly[0].length);
      const number = rest.match(/(?:^|[^0-9])(\d{1,3})(?=[^0-9]|$)/);
      if (number) return valid2(Number(seasonOnly[1]), Number(number[1]));
    }
    const named = text.match(/\b(?:show|series|holmes)[ ._-]+(\d{1,3})\b/i);
    if (named) return valid2(1, Number(named[1]));
    const leading = text.match(/^\s*(\d{1,3})(?=[\s._-]|$)/);
    if (leading) return valid2(1, Number(leading[1]));
    return null;
  }
  function valid2(season, episode) {
    if (!Number.isInteger(season) || !Number.isInteger(episode)) return null;
    if (season < 0 || season > 99 || episode < 1 || episode > 999) return null;
    return { season, episode };
  }
  var SMALL_WORDS = /* @__PURE__ */ new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
  function titleCase(text) {
    const words = text.toLowerCase().split(" ");
    return words.map((word, index) => {
      if (index > 0 && SMALL_WORDS.has(word)) return word;
      return word ? word[0].toUpperCase() + word.slice(1) : word;
    }).join(" ");
  }
  function episodeTitle(path, number, seriesNames = []) {
    let title = stripExtension(path).replace(/_+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
    title = title.replace(/[\s._-]*\bs(?:eason)?[ ._-]*\d{1,2}[ ._-]*e(?:p(?:isode)?)?[ ._-]*\d{1,3}\b[\s._-]*/gi, " ");
    title = title.replace(/[\s._-]*\b(?:episode|ep)[ ._-]*\d{1,3}\b[\s._-]*/gi, " ");
    title = title.replace(/\s+/g, " ").trim();
    title = title.replace(/^(?:season\s*\d{1,2}|#\d{1,3})[\s._:-]*/i, "").trim();
    const names = [...seriesNames].sort((a, b) => b.length - a.length);
    for (const name of names) {
      const lower = title.toLowerCase();
      const candidate = name.toLowerCase().replace(/^the\s+/, "");
      if (candidate && lower.startsWith(candidate)) {
        title = title.slice(candidate.length).replace(/^[\s._:-]+/, "").trim();
        break;
      }
      const tail = name.split(/\s+/).slice(-2).join(" ").toLowerCase();
      if (tail.includes(" ") && lower.startsWith(tail)) {
        title = title.slice(tail.length).replace(/^[\s._:-]+/, "").trim();
        break;
      }
    }
    const hadLeadingNumber = /^(?:19|20)\d{2}\b/.test(title) ? false : /^\d{1,3}(?:[\s._:-]+|$)/.test(title);
    if (hadLeadingNumber) title = title.replace(/^\d{1,3}[\s._:-]*/, "").trim();
    if (!title) return `Episode ${number.episode}`;
    const hasLower = /[a-z]/.test(title);
    if (!hasLower) title = titleCase(title);
    return cleanText(title, 140) || `Episode ${number.episode}`;
  }
  function buildEpisodes(files, archiveFiles, seriesNames = []) {
    const archiveByName = new Map(archiveFiles.map((f) => [filenameOf(f.name).toLowerCase(), f]));
    const best = /* @__PURE__ */ new Map();
    for (const file of files) {
      if (file.length < 5e4 || !isVideoFile(file.path)) continue;
      const lowerPath = file.path.toLowerCase().replace(/\\/g, "/");
      if (lowerPath.includes("/sample/") || /(^|\/)sample[ ._-]/.test(lowerPath)) continue;
      const base = stripExtension(file.path);
      const keyText = base.replace(/[._-]+/g, " ");
      const number = parseEpisodeNumber(keyText) ?? parseEpisodeNumber(file.path.replace(/[._-]+/g, " "));
      if (!number) continue;
      const archive = archiveByName.get(filenameOf(file.path).toLowerCase());
      const score = fileScore(archive, filenameOf(file.path), file.length);
      const key = `${number.season}:${number.episode}`;
      const existing = best.get(key);
      if (!existing || score > existing.score) {
        best.set(key, { file, base, number, archive, score });
      }
    }
    return [...best.values()].sort((a, b) => a.number.season - b.number.season || a.number.episode - b.number.episode || a.base.localeCompare(b.base)).slice(0, MAX_EPISODES).map((c) => ({
      season: c.number.season,
      episode: c.number.episode,
      title: episodeTitle(c.file.path, c.number, seriesNames),
      fileIndex: c.file.index,
      filename: filenameOf(c.file.path),
      path: c.file.path,
      size: c.file.length,
      quality: qualityLabel(c.archive, filenameOf(c.file.path))
    }));
  }
  function parseSeriesRequestId(itemId) {
    const parts = itemId.split(":");
    if (parts.length !== 4 || parts[0] !== "ia") return null;
    const identifier = parts[1];
    const season = Number(parts[2]);
    const episode = Number(parts[3]);
    if (!Number.isInteger(season) || !Number.isInteger(episode) || season < 0 || episode < 1) return null;
    return { identifier, season, episode };
  }

  // src/subtitles.ts
  var CINEMETA_BASE = "https://v3-cinemeta.strem.io";
  var OPENSUBTITLES_BASE = "https://opensubtitles-v3.strem.io";
  var MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
  var DEFAULT_TIMEOUT_MS2 = 1e4;
  var DEFAULT_CACHE_TTL_MS2 = 10 * 6e4;
  var CINEMETA_CACHE_TTL_MS = 30 * 6e4;
  var MAX_SUBTITLES = 200;
  var MAX_CACHE_ENTRIES = 80;
  function remember3(cache, key, value, ttlMs) {
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== void 0) cache.delete(oldest);
    }
    cache.set(key, { value, expires: Date.now() + ttlMs });
  }
  function cleanText2(value, maxLength) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    return String(value).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
  }
  function titleWords(value) {
    const normalized = value.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();
    return normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  }
  function titleKey(value) {
    return titleWords(value).join(" ");
  }
  function withoutTrailingYear(value) {
    return value.replace(/\s*[\(\[]\s*(?:18|19|20|21)\d{2}\s*[\)\]]\s*$/g, "").replace(/\s+(?:18|19|20|21)\d{2}\s*$/g, "").trim();
  }
  function chooseMeta(metas, title, year) {
    const wanted = titleWords(withoutTrailingYear(title));
    const wantedKey = wanted.join(" ");
    if (wanted.length === 0) return null;
    let best = null;
    for (let index = 0; index < metas.length; index++) {
      const meta = metas[index];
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
  function safeSubtitleUrl(value) {
    if (typeof value !== "string") return null;
    let url;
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
  function subtitleLabel(item, lang) {
    const release = [item.movieReleaseName, item.subtitleFileName, item.releaseGroup].map((value) => cleanText2(value, 96)).find(Boolean);
    if (!release) return void 0;
    return cleanText2(`${lang} \xB7 ${release}`, 110) || void 0;
  }
  var OpenSubtitles = class {
    fetchImpl;
    timeoutMs;
    cacheTtlMs;
    cinemetaBase;
    opensubtitlesBase;
    metaCache = /* @__PURE__ */ new Map();
    subtitleCache = /* @__PURE__ */ new Map();
    constructor(options = {}) {
      this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
      this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS2;
      this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS2;
      this.cinemetaBase = (options.cinemetaBase ?? CINEMETA_BASE).replace(/\/+$/, "");
      this.opensubtitlesBase = (options.opensubtitlesBase ?? OPENSUBTITLES_BASE).replace(/\/+$/, "");
    }
    async fetchJson(url) {
      const response = await this.fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json,text/plain;q=0.8,*/*;q=0.5" },
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const length = Number(response.headers.get("content-length") ?? "");
      if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) throw new Error("response too large");
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_RESPONSE_BYTES) throw new Error("response too large");
      const text = new TextDecoder("utf-8").decode(buffer);
      return JSON.parse(text);
    }
    async resolveImdbId(type, title, year) {
      const cleanTitle = cleanText2(withoutTrailingYear(title), 120);
      if (!cleanTitle) return null;
      const key = `${type}|${titleKey(cleanTitle)}|${year ?? ""}`;
      const cached = this.metaCache.get(key);
      if (cached && cached.expires > Date.now()) return cached.value;
      const url = `${this.cinemetaBase}/catalog/${type}/top/search=${encodeURIComponent(cleanTitle)}.json`;
      const raw = await this.fetchJson(url);
      const metas = raw && typeof raw === "object" && Array.isArray(raw.metas) ? raw.metas : [];
      const imdbId = chooseMeta(metas, cleanTitle, year);
      remember3(this.metaCache, key, imdbId, CINEMETA_CACHE_TTL_MS);
      return imdbId;
    }
    async search(request2) {
      const type = request2.type === "series" ? "series" : "movie";
      const title = cleanText2(request2.title, 160);
      if (!title) return [];
      const explicitImdb = typeof request2.imdbId === "string" && /^tt\d{5,10}$/.test(request2.imdbId.trim()) ? request2.imdbId.trim() : "";
      const season = Number.isInteger(request2.season) && (request2.season ?? -1) >= 0 ? request2.season : void 0;
      const episode = Number.isInteger(request2.episode) && (request2.episode ?? -1) >= 0 ? request2.episode : void 0;
      const cacheKey = JSON.stringify({
        type,
        title: title.toLowerCase(),
        year: request2.year ?? null,
        season: season ?? null,
        episode: episode ?? null,
        imdbId: explicitImdb || null,
        videoHash: request2.videoHash ?? null,
        videoSize: request2.videoSize ?? null,
        filename: request2.filename ?? null
      });
      if (this.cacheTtlMs > 0) {
        const cached = this.subtitleCache.get(cacheKey);
        if (cached && cached.expires > Date.now()) return cached.value.map((subtitle) => ({ ...subtitle }));
      }
      const imdbId = explicitImdb || await this.resolveImdbId(type, title, request2.year);
      if (!imdbId) return [];
      if (type === "series" && (season === void 0 || episode === void 0)) return [];
      const baseId = type === "series" ? `${imdbId}:${season}:${episode}` : imdbId;
      const extras = [];
      if (request2.videoHash) extras.push(`videoHash=${encodeURIComponent(cleanText2(request2.videoHash, 80))}`);
      if (request2.videoSize && Number.isFinite(request2.videoSize) && request2.videoSize > 0) {
        extras.push(`videoSize=${Math.round(request2.videoSize)}`);
      }
      if (request2.filename) extras.push(`filename=${encodeURIComponent(cleanText2(request2.filename, 200))}`);
      const extraPath = extras.length > 0 ? `/${extras.join("&")}` : "";
      const url = `${this.opensubtitlesBase}/subtitles/${type}/${baseId}${extraPath}.json`;
      const raw = await this.fetchJson(url);
      const rows = raw && typeof raw === "object" && Array.isArray(raw.subtitles) ? raw.subtitles : [];
      const subtitles = [];
      const seenIds = /* @__PURE__ */ new Set();
      const seenUrls = /* @__PURE__ */ new Set();
      for (const row of rows) {
        if (!isRecord2(row)) continue;
        const subtitleUrl = safeSubtitleUrl(row.url);
        if (!subtitleUrl || seenUrls.has(subtitleUrl)) continue;
        const lang = cleanText2(row.lang ?? row.SubLanguageID ?? "und", 20).toLowerCase() || "und";
        const rawId = cleanText2(row.id, 80);
        let id = rawId ? `os:${rawId}` : `os:${subtitles.length + 1}`;
        if (seenIds.has(id)) id = `${id}:${subtitles.length + 1}`;
        seenIds.add(id);
        seenUrls.add(subtitleUrl);
        const label = subtitleLabel(row, lang);
        subtitles.push({ id, url: subtitleUrl, lang, ...label ? { label } : {} });
        if (subtitles.length >= MAX_SUBTITLES) break;
      }
      if (this.cacheTtlMs > 0) remember3(this.subtitleCache, cacheKey, subtitles.map((subtitle) => ({ ...subtitle })), this.cacheTtlMs);
      return subtitles;
    }
  };
  function isRecord2(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  // src/torrentSites.ts
  var SITE_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  var MAX_RESPONSE_BYTES2 = 2 * 1024 * 1024;
  var DEFAULT_TIMEOUT_MS3 = 4500;
  var DEFAULT_TOTAL_TIMEOUT_MS = 7e3;
  var DEFAULT_CACHE_TTL_MS3 = 5 * 6e4;
  var PER_SITE_LIMIT = 8;
  var DETAIL_FETCH_LIMIT = 5;
  var MAX_RESULTS = 20;
  var MAX_CACHED_QUERIES = 60;
  var TORRENT_SITES = [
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
    { id: "subsplease", name: "SubsPlease", homepage: "https://subsplease.org", language: "en", anime: true }
  ];
  function requestSignal(ctx) {
    const remaining = ctx.deadline - Date.now();
    if (remaining <= 0) throw new Error("the search budget ran out");
    return AbortSignal.timeout(Math.max(1, Math.min(ctx.timeoutMs, remaining)));
  }
  async function fetchText(url, ctx, accept = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", extraHeaders = {}) {
    const response = await ctx.fetchImpl(url, {
      headers: {
        "User-Agent": SITE_USER_AGENT,
        Accept: accept,
        "Accept-Language": "en-US,en;q=0.8",
        ...extraHeaders
      },
      redirect: "follow",
      signal: requestSignal(ctx)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const length = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES2) throw new Error("response too large");
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_RESPONSE_BYTES2) throw new Error("response too large");
    return { text: new TextDecoder("utf-8").decode(buffer), url: response.url || url };
  }
  async function fetchJson(url, ctx) {
    const { text } = await fetchText(url, ctx, "application/json,text/plain;q=0.8,*/*;q=0.5");
    return JSON.parse(text);
  }
  async function fetchLocation(url, ctx, extraHeaders = {}) {
    const response = await ctx.fetchImpl(url, {
      headers: {
        "User-Agent": SITE_USER_AGENT,
        Accept: "*/*",
        ...extraHeaders
      },
      redirect: "manual",
      signal: requestSignal(ctx)
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      return location ? decodeEntities2(location) : null;
    }
    if (response.ok) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > 64 * 1024) return null;
      const text = new TextDecoder("utf-8").decode(buffer);
      return /magnet:\?[^"'<>\\\s]+/i.exec(text)?.[0] ?? null;
    }
    return null;
  }
  function isRecord3(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function decodeEntities2(value) {
    return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;|&#0*38;|&#x0*26;/gi, "&").replace(/&quot;|&#0*34;/gi, '"').replace(/&#0*39;|&apos;|&#x0*27;/gi, "'").replace(/&lt;|&#0*60;/gi, "<").replace(/&gt;|&#0*62;/gi, ">").replace(/&nbsp;|&#0*160;/gi, " ");
  }
  function plain(value, maxLength = 200) {
    return cleanText(decodeEntities2(value), maxLength);
  }
  function parseSizeBytes(value) {
    if (!value) return void 0;
    const match = /(\d+(?:[.,]\d+)?)\s*(TiB|TB|GiB|GB|MiB|MB|KiB|KB|B)\b/i.exec(value);
    if (!match) return void 0;
    const amount = Number(match[1].replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) return void 0;
    const unit = match[2].toUpperCase();
    const factors = {
      B: 1,
      KB: 1024,
      KIB: 1024,
      MB: 1024 ** 2,
      MIB: 1024 ** 2,
      GB: 1024 ** 3,
      GIB: 1024 ** 3,
      TB: 1024 ** 4,
      TIB: 1024 ** 4
    };
    return Math.round(amount * (factors[unit] ?? 1));
  }
  function firstNumber(value) {
    if (!value) return void 0;
    const match = /\d[\d,]*/.exec(value);
    if (!match) return void 0;
    const n = Number(match[0].replace(/,/g, ""));
    return Number.isFinite(n) ? n : void 0;
  }
  function tagText(block, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, "i").exec(block);
    return match ? decodeEntities2(match[1]).replace(/<[^>]+>/g, " ").trim() : "";
  }
  function rssItems(xml) {
    const items = [];
    const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
    let match;
    while ((match = re.exec(xml)) !== null) items.push(match[1]);
    return items;
  }
  function resolveHttpUrl2(href, base) {
    if (!href) return void 0;
    const cleaned = decodeEntities2(href.trim());
    if (!cleaned || cleaned.startsWith("#") || /^(javascript|mailto|data):/i.test(cleaned)) return void 0;
    try {
      const url = new URL(cleaned, base);
      if (url.protocol !== "http:" && url.protocol !== "https:") return void 0;
      url.hash = "";
      return url.href;
    } catch {
      return void 0;
    }
  }
  function magnetFromHtml(html) {
    const decoded = html.replace(/&amp;/gi, "&");
    const match = /magnet:\?[^"'<>\\\s]+/i.exec(decoded);
    if (!match) return null;
    return parseMagnetUri(match[0].replace(/[),.;]+$/, ""));
  }
  function selectorText(scope, selector) {
    if (!selector) return "";
    try {
      const el = scope.querySelector(selector);
      return el ? cleanText(decodeEntities2(el.text ?? ""), 200) : "";
    } catch {
      return "";
    }
  }
  function makeHit(site, input) {
    const hash = normalizeInfoHash(input.infoHash);
    if (!hash) return null;
    const title = plain(input.title, 180);
    if (!title) return null;
    const quality = qualityLabel(void 0, title);
    return {
      siteId: site.id,
      siteName: site.name,
      title,
      infoHash: hash,
      ...input.size && input.size > 0 ? { size: Math.round(input.size) } : {},
      ...input.seeders !== void 0 && Number.isFinite(input.seeders) ? { seeders: input.seeders } : {},
      quality,
      ...input.pageUrl ? { pageUrl: input.pageUrl } : {},
      language: site.language,
      ...site.anime ? { anime: true } : {}
    };
  }
  function queryText(query) {
    const title = cleanText(query.title, 120);
    if (query.type === "series" && query.season && query.episode) {
      return `${title} S${String(query.season).padStart(2, "0")}E${String(query.episode).padStart(2, "0")}`;
    }
    return title;
  }
  function episodeCode(query) {
    if (!query.season || !query.episode) return "";
    return `S${String(query.season).padStart(2, "0")}E${String(query.episode).padStart(2, "0")}`;
  }
  function searchYts(query, ctx) {
    if (query.type === "series") return Promise.resolve([]);
    return (async () => {
      const url = `https://yts.mx/api/v2/list_movies.json?query_term=${encodeURIComponent(query.title)}&limit=10`;
      const raw = await fetchJson(url, ctx);
      if (!isRecord3(raw) || !isRecord3(raw.data) || !Array.isArray(raw.data.movies)) return [];
      const site = TORRENT_SITES.find((s) => s.id === "yts");
      const hits = [];
      for (const movie of raw.data.movies) {
        if (!isRecord3(movie) || !Array.isArray(movie.torrents)) continue;
        const movieTitle = [movie.title_long, movie.title].find((v) => typeof v === "string" && v);
        if (!movieTitle) continue;
        for (const torrent of movie.torrents) {
          if (!isRecord3(torrent) || typeof torrent.hash !== "string") continue;
          const type = typeof torrent.type === "string" ? torrent.type : "";
          const suffix = type === "web" ? "WEBRip" : type === "bluray" ? "BluRay" : type ? type.toUpperCase() : "";
          const title = `${movieTitle} ${torrent.quality ?? ""} ${suffix}`.replace(/\s+/g, " ").trim();
          const hit = makeHit(site, {
            title,
            infoHash: torrent.hash,
            size: Number(torrent.size_bytes) || void 0,
            seeders: Number(torrent.seeds) || void 0,
            pageUrl: typeof movie.url === "string" ? movie.url : void 0
          });
          if (hit) hits.push(hit);
          if (hits.length >= PER_SITE_LIMIT) return hits;
        }
      }
      return hits;
    })();
  }
  function searchThePirateBay(query, ctx) {
    return (async () => {
      const url = `https://apibay.org/q.php?q=${encodeURIComponent(queryText(query))}`;
      const raw = await fetchJson(url, ctx);
      if (!Array.isArray(raw)) return [];
      const site = TORRENT_SITES.find((s) => s.id === "thepiratebay");
      const hits = [];
      for (const row of raw) {
        if (!isRecord3(row)) continue;
        if (typeof row.id === "string" && row.id === "0") continue;
        const category = Number(row.category ?? 0);
        if (Number.isFinite(category) && category > 0 && (category < 200 || category >= 300)) continue;
        const hit = makeHit(site, {
          title: String(row.name ?? ""),
          infoHash: String(row.info_hash ?? ""),
          size: Number(row.size) || void 0,
          seeders: Number(row.seeders) || void 0,
          pageUrl: `https://thepiratebay.org/description.php?id=${encodeURIComponent(String(row.id ?? ""))}`
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function searchKnaben(query, ctx) {
    return (async () => {
      const url = `https://api.knaben.org/v2/search?q=${encodeURIComponent(queryText(query))}&sf=title&o=seeders&d=desc&s=${PER_SITE_LIMIT + 2}`;
      const raw = await fetchJson(url, ctx);
      const rows = isRecord3(raw) && Array.isArray(raw.hits) ? raw.hits : Array.isArray(raw) ? raw : [];
      const site = TORRENT_SITES.find((s) => s.id === "knaben");
      const hits = [];
      for (const row of rows) {
        if (!isRecord3(row)) continue;
        const categories = Array.isArray(row.categoryId) ? row.categoryId.map(Number) : [];
        if (categories.length > 0 && !categories.some((id) => id >= 2e6 && id < 3e6)) continue;
        const hash = normalizeInfoHash(row.hash) ?? (typeof row.magnetUrl === "string" ? parseMagnetUri(row.magnetUrl)?.infoHash ?? null : null);
        if (!hash) continue;
        const hit = makeHit(site, {
          title: String(row.title ?? ""),
          infoHash: hash,
          size: Number(row.bytes) || void 0,
          seeders: Number(row.seeders ?? row.liveSeeders) || void 0,
          pageUrl: typeof row.details === "string" ? row.details : void 0
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function searchNyaaSi(query, ctx) {
    return (async () => {
      const url = `https://nyaa.si/?page=rss&q=${encodeURIComponent(queryText(query))}&c=0_0&f=0`;
      const { text } = await fetchText(url, ctx, "application/rss+xml,application/xml;q=0.9,*/*;q=0.5");
      const site = TORRENT_SITES.find((s) => s.id === "nyaasi");
      const hits = [];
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
          pageUrl: tagText(item, "guid") || void 0
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function searchTokyoTosho(query, ctx) {
    return (async () => {
      const url = `https://www.tokyotosho.info/rss.php?terms=${encodeURIComponent(queryText(query))}`;
      const { text } = await fetchText(url, ctx, "application/rss+xml,application/xml;q=0.9,*/*;q=0.5");
      const site = TORRENT_SITES.find((s) => s.id === "tokyotosho");
      const hits = [];
      for (const item of rssItems(text)) {
        const category = tagText(item, "category").toLowerCase();
        if (/^(music|software|literature|manga|game)/.test(category)) continue;
        const title = tagText(item, "title");
        const description = decodeEntities2(item);
        const magnet = /magnet:\?[^"'<>\\\s]+/i.exec(description)?.[0] ?? "";
        const parsed = magnet ? parseMagnetUri(magnet.replace(/[),.;]+$/, "")) : null;
        if (!title || !parsed) continue;
        const sizeMatch = /Size:\s*([\d.,]+\s*[KMGT]?i?B)/i.exec(tagText(item, "description") || description);
        const hit = makeHit(site, {
          title,
          infoHash: parsed.infoHash,
          size: parseSizeBytes(sizeMatch?.[1]),
          pageUrl: tagText(item, "guid") || void 0
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function searchRutor(query, ctx) {
    return (async () => {
      const url = `https://rutor.info/search/0/0/000/0/${encodeURIComponent(queryText(query))}`;
      const { text } = await fetchText(url, ctx);
      const site = TORRENT_SITES.find((s) => s.id === "rutor");
      const root = parse(text);
      const hits = [];
      let rows = [];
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
        const pageUrl = resolveHttpUrl2(titleAnchor?.getAttribute("href"), url);
        const hit = makeHit(site, {
          title,
          infoHash: parsed.infoHash,
          size: parseSizeBytes(sizeText),
          seeders,
          ...pageUrl ? { pageUrl } : {}
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function titleWithEpisode(query) {
    const title = cleanText(query.title, 120);
    if (query.type === "series" && query.episode !== void 0) return `${title} ${query.episode}`;
    return title;
  }
  function searchBitsearch(query, ctx) {
    return (async () => {
      const url = `https://bitsearch.eu/api/v1/search?q=${encodeURIComponent(queryText(query))}&limit=${PER_SITE_LIMIT + 2}`;
      const raw = await fetchJson(url, ctx);
      const rows = isRecord3(raw) && Array.isArray(raw.results) ? raw.results : [];
      const site = TORRENT_SITES.find((s) => s.id === "bitsearch");
      const hits = [];
      for (const row of rows) {
        if (!isRecord3(row) || typeof row.title !== "string" || typeof row.infohash !== "string") continue;
        const hit = makeHit(site, {
          title: row.title,
          infoHash: row.infohash,
          size: Number(row.size) || void 0,
          seeders: Number(row.seeders) || void 0,
          ...typeof row.id === "string" ? { pageUrl: `https://bitsearch.eu/torrent/${encodeURIComponent(row.id)}` } : {}
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function searchTorrentsCsv(query, ctx) {
    return (async () => {
      const url = `https://torrents-csv.com/service/search?q=${encodeURIComponent(queryText(query))}&size=${PER_SITE_LIMIT + 2}`;
      const raw = await fetchJson(url, ctx);
      const rows = isRecord3(raw) && Array.isArray(raw.torrents) ? raw.torrents : [];
      const site = TORRENT_SITES.find((s) => s.id === "torrentscsv");
      const hits = [];
      for (const row of rows) {
        if (!isRecord3(row) || typeof row.name !== "string" || typeof row.infohash !== "string") continue;
        const hit = makeHit(site, {
          title: row.name,
          infoHash: row.infohash,
          size: Number(row.size_bytes) || void 0,
          seeders: Number(row.seeders) || void 0
        });
        if (hit) hits.push(hit);
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  function searchLimeTorrents(query, ctx) {
    return (async () => {
      const site = TORRENT_SITES.find((s) => s.id === "limetorrents");
      const bases = ["https://www.limetorrents.fun", "https://www.limetorrents.info", "https://limetorrents.lol"];
      for (const base of bases) {
        try {
          const { text, url } = await fetchText(`${base}/search/all/${encodeURIComponent(queryText(query))}/`, ctx);
          const root = parse(text);
          let rows = [];
          try {
            rows = root.querySelectorAll("table.table2 tr").slice(0, 40);
          } catch {
            rows = [];
          }
          const hits = [];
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
            const pageUrl = resolveHttpUrl2(titleAnchor?.getAttribute("href"), url);
            const hit = makeHit(site, {
              title,
              infoHash: hashMatch[1],
              size,
              seeders,
              ...pageUrl ? { pageUrl } : {}
            });
            if (hit) hits.push(hit);
            if (hits.length >= PER_SITE_LIMIT) break;
          }
          if (hits.length > 0) return hits;
        } catch {
        }
      }
      return [];
    })();
  }
  function searchTheRarbg(query, ctx) {
    return (async () => {
      const site = TORRENT_SITES.find((s) => s.id === "therarbg");
      const headers = { Cookie: "tgok=1" };
      const searchUrl = `https://therarbg.to/get-posts/keywords:${encodeURIComponent(queryText(query))}/`;
      const page = await fetchText(searchUrl, ctx, void 0, headers);
      const root = parse(page.text);
      const candidates = [];
      const seen = /* @__PURE__ */ new Set();
      for (const anchor of root.querySelectorAll('a[href^="/post-detail/"]')) {
        const href = resolveHttpUrl2(anchor.getAttribute("href"), page.url);
        if (!href || seen.has(href)) continue;
        seen.add(href);
        const title = cleanText(anchor.getAttribute("title") ?? anchor.text ?? "", 180);
        if (!title) continue;
        candidates.push({ url: href, title });
        if (candidates.length >= DETAIL_FETCH_LIMIT) break;
      }
      const hits = [];
      await Promise.all(
        candidates.map(async (candidate) => {
          try {
            const detail = await fetchText(candidate.url, ctx, void 0, headers);
            const magnet = magnetFromHtml(detail.text);
            if (!magnet) return;
            const descRaw = /<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i.exec(detail.text)?.[1] ?? "";
            const desc = decodeEntities2(descRaw);
            const stats = /torrent,\s*(.+?)\s+with\s+(\d+)\s+seeders?\s+and\s+(\d+)\s+leechers?/i.exec(desc);
            const hit = makeHit(site, {
              title: candidate.title,
              infoHash: magnet.infoHash,
              size: parseSizeBytes(stats?.[1]),
              seeders: stats ? Number(stats[2]) : void 0,
              pageUrl: candidate.url
            });
            if (hit) hits.push(hit);
          } catch {
          }
        })
      );
      return hits.slice(0, PER_SITE_LIMIT);
    })();
  }
  function searchBtdig(query, ctx) {
    return (async () => {
      const site = TORRENT_SITES.find((s) => s.id === "btdig");
      const url = `https://btdig.com/search?q=${encodeURIComponent(queryText(query))}`;
      const { text, url: pageUrl } = await fetchText(url, ctx);
      const root = parse(text);
      const hits = [];
      let rows = [];
      try {
        rows = root.querySelectorAll(".one_result").slice(0, 20);
      } catch {
        rows = [];
      }
      for (const row of rows) {
        const anchor = row.querySelector(".torrent_name a");
        const href = resolveHttpUrl2(anchor?.getAttribute("href"), pageUrl);
        if (!anchor || !href) continue;
        let pathHash = null;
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
  function searchAniRena(query, ctx) {
    return (async () => {
      const site = TORRENT_SITES.find((s) => s.id === "anirena");
      const url = `https://www.anirena.com/?q=${encodeURIComponent(titleWithEpisode(query))}`;
      const { text, url: pageUrl } = await fetchText(url, ctx);
      const root = parse(text);
      let rows = [];
      try {
        rows = root.querySelectorAll("table.tl-table tbody tr").slice(0, 60);
      } catch {
        rows = [];
      }
      const candidates = [];
      const seen = /* @__PURE__ */ new Set();
      for (const row of rows) {
        const link = row.querySelector("a[href^='/torrent/']");
        const href = link?.getAttribute("href") ?? "";
        const uuid = /\/torrent\/([^/?#]+)/.exec(href)?.[1];
        if (!link || !uuid || seen.has(uuid)) continue;
        const category = row.querySelector("td.col-cat")?.getAttribute("title") ?? "";
        if (category && !/anime|video|movie|tv|live/i.test(category)) continue;
        const title = cleanText(link.text ?? "", 180);
        if (!title) continue;
        const itemUrl = resolveHttpUrl2(href, pageUrl);
        if (!itemUrl) continue;
        seen.add(uuid);
        candidates.push({
          uuid,
          title,
          size: parseSizeBytes(row.querySelector(".tl-meta-size")?.text),
          seeders: firstNumber(row.querySelector(".tl-se")?.text),
          pageUrl: itemUrl
        });
        if (candidates.length >= DETAIL_FETCH_LIMIT) break;
      }
      const hits = [];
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
              pageUrl: candidate.pageUrl
            });
            if (hit) hits.push(hit);
          } catch {
          }
        })
      );
      return hits.slice(0, PER_SITE_LIMIT);
    })();
  }
  function searchSubsPlease(query, ctx) {
    return (async () => {
      const site = TORRENT_SITES.find((s) => s.id === "subsplease");
      const url = `https://subsplease.org/api/?f=search&tz=Europe/Stockholm&s=${encodeURIComponent(titleWithEpisode(query))}`;
      const raw = await fetchJson(url, ctx);
      if (!isRecord3(raw)) return [];
      const hits = [];
      for (const [key, value] of Object.entries(raw)) {
        if (!isRecord3(value) || !Array.isArray(value.downloads)) continue;
        if (query.type === "series" && query.episode !== void 0 && value.episode !== void 0 && Number(value.episode) !== query.episode) continue;
        const show = typeof value.show === "string" && value.show ? value.show : key;
        const episode = value.episode !== void 0 ? String(value.episode) : "";
        const baseTitle = cleanText(episode ? `${show} - ${episode}` : key, 160);
        const pageUrl = typeof value.page === "string" && value.page ? `https://subsplease.org/shows/${encodeURIComponent(value.page)}/` : void 0;
        for (const download of value.downloads) {
          if (!isRecord3(download) || typeof download.magnet !== "string") continue;
          const magnet = parseMagnetUri(download.magnet);
          if (!magnet) continue;
          const res = cleanText(download.res, 10);
          const title = res ? `${baseTitle} [${res}p]` : baseTitle;
          const size = /[?&]xl=(\d+)/i.exec(download.magnet)?.[1];
          const hit = makeHit(site, {
            title,
            infoHash: magnet.infoHash,
            size: size ? Number(size) : void 0,
            ...pageUrl ? { pageUrl } : {}
          });
          if (hit) hits.push(hit);
          if (hits.length >= PER_SITE_LIMIT) break;
        }
        if (hits.length >= PER_SITE_LIMIT) break;
      }
      return hits;
    })();
  }
  var HTML_SPECS = {
    eztv: {
      searchUrls: (q) => [`https://eztvx.to/search/${encodeURIComponent(q)}`, `https://eztv.re/search/${encodeURIComponent(q)}`],
      rowSelector: "table tr",
      titleSelector: "td a[href*='/ep/']",
      linkPattern: /\/ep\/\d+/i
    },
    rarbg: {
      searchUrls: (q) => [`https://rarbg.to/torrents.php?search=${encodeURIComponent(q)}`],
      rowSelector: "table.lista2t tbody tr",
      linkPattern: /\/torrent\//i,
      titleSelector: "a[href*='/torrent/']",
      sizeSelector: "td:nth-child(5)",
      seedersSelector: "td:nth-child(6)"
    },
    "1337x": {
      searchUrls: (q) => [`https://1337x.to/search/${encodeURIComponent(q)}/1/`],
      rowSelector: ".table-list tbody tr",
      linkSelector: "a[href^='/torrent/']",
      linkPattern: /\/torrent\//i,
      seedersSelector: "td.coll-2",
      sizeSelector: "td.coll-4"
    },
    ext: {
      searchUrls: (q) => [`https://ext.to/search/?q=${encodeURIComponent(q)}`, `https://ext.to/search/${encodeURIComponent(q)}/`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i,
      sizeSelector: "td:nth-child(3)",
      seedersSelector: "td:nth-child(4)"
    },
    kickasstorrents: {
      searchUrls: (q) => [`https://kickasstorrents.to/usearch/${encodeURIComponent(q)}/`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i,
      magnetSelector: "a[title='Torrent magnet link'], a[href^='magnet:']",
      sizeSelector: "td[data-title='Size']",
      seedersSelector: "td[data-title='Seed']"
    },
    torrentgalaxy: {
      searchUrls: (q) => [
        `https://torrentgalaxy.io/torrents.php?search=${encodeURIComponent(q)}`,
        `https://torrentgalaxy.to/torrents.php?search=${encodeURIComponent(q)}`
      ],
      rowSelector: ".tgxtable > div, table tbody tr",
      linkPattern: /\/torrent\//i
    },
    uindex: {
      searchUrls: (q) => [`https://uindex.org/search.php?search=${encodeURIComponent(q)}`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i
    },
    magnetdl: {
      searchUrls: (q) => [`https://magnetdl.homes/search/${encodeURIComponent(q)}/1/`],
      rowSelector: "table tbody tr",
      titleSelector: "td:nth-child(2)",
      magnetSelector: "a[href^='magnet:']",
      direct: true
    },
    horriblesubs: {
      searchUrls: (q) => [`https://horriblesubs.info/?s=${encodeURIComponent(q)}`],
      rowSelector: "article, .search-result",
      linkPattern: /\/shows\//i
    },
    anidex: {
      searchUrls: (q) => [`https://anidex.info/?q=${encodeURIComponent(q)}&s=seeders&o=desc`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i
    },
    nekobt: {
      searchUrls: (q) => [`https://nekobt.to/search?q=${encodeURIComponent(q)}`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i
    },
    rutracker: {
      searchUrls: (q) => [`https://rutracker.org/forum/tracker.php?nm=${encodeURIComponent(q)}`],
      rowSelector: "table.forumline tr",
      titleSelector: "a.topictitle",
      linkPattern: /viewtopic\.php\?t=\d+/i
    },
    comando: {
      searchUrls: (q) => [`https://comando.la/page/1/?s=${encodeURIComponent(q)}`],
      rowSelector: "article",
      titleSelector: "h2",
      linkSelector: "h2 > a"
    },
    bludv: {
      searchUrls: (q) => [`https://bludv.xyz/?s=${encodeURIComponent(q)}`],
      rowSelector: "article",
      titleSelector: "h2, .entry-title",
      linkSelector: "h2 a, .entry-title a"
    },
    micoleaodublado: {
      searchUrls: (q) => [`https://micoleaodublado.com/?s=${encodeURIComponent(q)}`],
      rowSelector: "article",
      titleSelector: "h2",
      linkSelector: "h2 a"
    },
    torrent9: {
      searchUrls: (q) => [`https://www.torrent9.gg/search/${encodeURIComponent(q)}`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i,
      seedersSelector: "span.seed_ok"
    },
    ilcorsaronero: {
      searchUrls: (q) => [`https://www.ilcorsaronero.link/cerca/${encodeURIComponent(q)}`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i
    },
    mejortorrent: {
      searchUrls: (q) => [`https://www.mejortorrent.wtf/buscar.php?q=${encodeURIComponent(q)}`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrents?\//i
    },
    wolfmax4k: {
      searchUrls: (q) => [`https://www.wolfmax4k.com/?s=${encodeURIComponent(q)}`],
      rowSelector: "article",
      titleSelector: "h2, h3",
      linkSelector: "h2 a, h3 a",
      linkPattern: /\/pelicula\//i
    },
    cinecalidad: {
      searchUrls: (q) => [`https://www.cinecalidad.lat/?s=${encodeURIComponent(q)}`],
      rowSelector: "article",
      titleSelector: "h2",
      linkSelector: "h2 a"
    },
    besttorrents: {
      searchUrls: (q) => [`https://www.besttorrents.pl/szukaj,${encodeURIComponent(q)}`],
      rowSelector: "table tbody tr",
      linkPattern: /\/torrent\//i
    }
  };
  var ANIMETOSHO_SPEC = {
    searchUrls: (q) => [`https://animetosho.org/search?q=${encodeURIComponent(q)}`],
    rowSelector: ".home_list_entry",
    titleSelector: ".link a",
    linkSelector: ".link a",
    linkPattern: /\/view\//i,
    magnetSelector: "a[href^='magnet:']",
    sizeSelector: ".size",
    seedersSelector: "span[title^='Seeders']"
  };
  function extractHtmlRows(html, pageUrl, spec) {
    let root;
    try {
      root = parse(html);
    } catch {
      return [];
    }
    const rows = spec.rowSelector ? (() => {
      try {
        return root.querySelectorAll(spec.rowSelector).slice(0, 60);
      } catch {
        return [];
      }
    })() : [];
    const out = [];
    const pushRow = (elements, fallbackElement) => {
      const scope = fallbackElement ?? elements[0];
      if (!scope) return;
      let anchors = [];
      try {
        anchors = spec.linkSelector ? scope.querySelectorAll(spec.linkSelector) : scope.querySelectorAll("a[href]");
      } catch {
        anchors = [];
      }
      if (spec.linkSelector) {
        if (anchors.length === 0 && fallbackElement) {
          try {
            anchors = fallbackElement.querySelectorAll("a[href]");
          } catch {
            anchors = [];
          }
        }
      }
      const anchor = anchors.find((a) => {
        const href = a.getAttribute("href") ?? "";
        if (spec.linkPattern) return spec.linkPattern.test(href);
        return !!resolveHttpUrl2(href, pageUrl);
      }) ?? anchors.find((a) => !!resolveHttpUrl2(a.getAttribute("href"), pageUrl));
      let link;
      if (anchor) {
        if (spec.linkPattern) {
          const pattern = new RegExp(spec.linkPattern.source, spec.linkPattern.flags.replace("g", ""));
          if (pattern.test(anchor.getAttribute("href") ?? "")) link = resolveHttpUrl2(anchor.getAttribute("href"), pageUrl);
        } else {
          link = resolveHttpUrl2(anchor.getAttribute("href"), pageUrl);
        }
      }
      if (spec.direct && !link) link = pageUrl;
      if (!link && !spec.direct) return;
      let magnet = null;
      if (spec.magnetSelector) {
        try {
          const magnetEl = scope.querySelector(spec.magnetSelector);
          const href = magnetEl?.getAttribute("href");
          if (href) magnet = parseMagnetUri(href);
        } catch {
        }
      }
      if (!magnet) {
        try {
          for (const a of scope.querySelectorAll("a[href^='magnet:']")) {
            magnet = parseMagnetUri(a.getAttribute("href") ?? "");
            if (magnet) break;
          }
        } catch {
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
      out.push({ title, ...link ? { link } : {}, ...magnet ? { magnet } : {}, size, seeders });
    };
    if (rows.length > 0) {
      for (const row of rows) {
        pushRow([row], row);
        if (out.length >= PER_SITE_LIMIT * 2) break;
      }
    } else {
      let anchors = [];
      try {
        anchors = root.querySelectorAll("a[href]");
      } catch {
        anchors = [];
      }
      const seen = /* @__PURE__ */ new Set();
      for (const anchor of anchors) {
        const href = anchor.getAttribute("href") ?? "";
        if (spec.linkPattern && !spec.linkPattern.test(href)) continue;
        const link = resolveHttpUrl2(href, pageUrl);
        if (!link || seen.has(link)) continue;
        seen.add(link);
        const title = cleanText(anchor.text ?? "", 180);
        if (!title || title.length < 2) continue;
        out.push({ title, link, size: void 0, seeders: void 0 });
        if (out.length >= PER_SITE_LIMIT * 2) break;
      }
    }
    return out;
  }
  async function searchHtmlSpec(site, spec, query, ctx) {
    let rows = [];
    for (const url of spec.searchUrls(queryText(query))) {
      try {
        const page = await fetchText(url, ctx);
        const extracted = extractHtmlRows(page.text, page.url, spec);
        if (extracted.length > 0) {
          rows = extracted;
          break;
        }
      } catch {
      }
    }
    if (rows.length === 0) return [];
    const hits = [];
    const needDetails = rows.filter((row) => !row.magnet && row.link).slice(0, DETAIL_FETCH_LIMIT);
    const detailMagnets = /* @__PURE__ */ new Map();
    await Promise.all(
      needDetails.map(async (row) => {
        if (!row.link) return;
        try {
          const page = await fetchText(row.link, ctx);
          const parsed = magnetFromHtml(page.text);
          if (parsed) detailMagnets.set(row.link, parsed);
        } catch {
        }
      })
    );
    const seen = /* @__PURE__ */ new Set();
    for (const row of rows) {
      const magnet = row.magnet ?? (row.link ? detailMagnets.get(row.link) : void 0);
      if (!magnet) continue;
      if (seen.has(magnet.infoHash)) continue;
      seen.add(magnet.infoHash);
      const title = row.title.length > 3 ? row.title : magnet.name ?? row.title;
      const hit = makeHit(site, {
        title,
        infoHash: magnet.infoHash,
        size: row.size,
        seeders: row.seeders,
        ...row.link ? { pageUrl: row.link } : {}
      });
      if (hit) hits.push(hit);
      if (hits.length >= PER_SITE_LIMIT) break;
    }
    return hits;
  }
  async function searchSite(site, query, ctx) {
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
  var STOP_WORDS = /* @__PURE__ */ new Set(["the", "a", "an", "of", "and", "in", "on", "for", "to"]);
  function titleTokens(value) {
    return searchTokens(value).map((t) => t.toLowerCase()).filter((t) => !STOP_WORDS.has(t));
  }
  function relevant(query, hit) {
    const wanted = titleTokens(query.title);
    if (wanted.length === 0) return true;
    const titleSet = new Set(titleTokens(hit.title));
    if (!wanted.every((token) => titleSet.has(token))) return false;
    if (query.type !== "series" && query.year) {
      const years = [...hit.title.matchAll(/\b(19\d{2}|20\d{2})\b/g)].map((m) => Number(m[1]));
      if (years.length > 0 && !years.includes(query.year)) return false;
    }
    return true;
  }
  function scoreHit(query, hit) {
    const seeders = Math.log1p(Math.max(0, hit.seeders ?? 0)) * 12;
    const qualityScores = { "4K": 18, "1080p": 12, "720p": 8, "480p": 4 };
    const quality = qualityScores[hit.quality] ?? 0;
    const episode = episodeCode(query);
    const episodeMatch = episode && hit.title.toUpperCase().includes(episode) ? 15 : 0;
    const yearMatch = query.year && hit.title.includes(String(query.year)) ? 10 : 0;
    return seeders + quality + episodeMatch + yearMatch;
  }
  var TorrentIndexers = class {
    fetchImpl;
    timeoutMs;
    totalTimeoutMs;
    cacheTtlMs;
    enabled;
    cache = /* @__PURE__ */ new Map();
    constructor(options = {}) {
      this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
      this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS3;
      this.totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
      this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS3;
      const requested = options.sites ? new Set(options.sites.map((s) => s.trim().toLowerCase()).filter(Boolean)) : null;
      this.enabled = requested ? TORRENT_SITES.filter((site) => requested.has(site.id.toLowerCase())) : TORRENT_SITES;
    }
    list() {
      return this.enabled;
    }
    async search(query) {
      const title = cleanText(query.title, 120);
      if (!title) return [];
      const normalized = {
        title,
        year: parseYear(query.year),
        type: query.type === "series" ? "series" : "movie",
        ...query.season ? { season: query.season } : {},
        ...query.episode ? { episode: query.episode } : {}
      };
      const cacheKey = JSON.stringify({
        title: normalized.title.toLowerCase(),
        year: normalized.year ?? null,
        type: normalized.type,
        season: normalized.season ?? null,
        episode: normalized.episode ?? null,
        sites: this.enabled.map((s) => s.id)
      });
      if (this.cacheTtlMs > 0) {
        const cached = this.cache.get(cacheKey);
        if (cached && cached.expires > Date.now()) return cached.value.map((h) => ({ ...h }));
      }
      if (this.enabled.length === 0) return [];
      const ctx = {
        fetchImpl: this.fetchImpl,
        deadline: Date.now() + this.totalTimeoutMs,
        timeoutMs: this.timeoutMs
      };
      const settled = await Promise.allSettled(this.enabled.map((site) => searchSite(site, normalized, ctx)));
      const all = [];
      for (const result of settled) {
        if (result.status === "fulfilled") all.push(...result.value);
      }
      const byHash = /* @__PURE__ */ new Map();
      for (const hit of all) {
        if (!relevant(normalized, hit)) continue;
        const existing = byHash.get(hit.infoHash);
        if (!existing || (hit.seeders ?? 0) > (existing.seeders ?? 0)) byHash.set(hit.infoHash, hit);
      }
      const siteOrder = new Map(this.enabled.map((site, index) => [site.id, index]));
      const hits = [...byHash.values()].sort((a, b) => {
        const diff = scoreHit(normalized, b) - scoreHit(normalized, a);
        if (Math.abs(diff) > 1e-3) return diff;
        const ai = siteOrder.get(a.siteId) ?? 999;
        const bi = siteOrder.get(b.siteId) ?? 999;
        return ai - bi || a.title.localeCompare(b.title);
      }).slice(0, MAX_RESULTS);
      if (this.cache.size >= MAX_CACHED_QUERIES) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== void 0) this.cache.delete(oldest);
      }
      if (this.cacheTtlMs > 0) this.cache.set(cacheKey, { value: hits.map((h) => ({ ...h })), expires: Date.now() + this.cacheTtlMs });
      return hits;
    }
  };

  // kinora/entry.ts
  function encodeBase64Url(bytes) {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeBase64Url(value) {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded + "=".repeat((4 - padded.length % 4) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  }
  function installBrowserGlobals(host) {
    const g = globalThis;
    if (!g.Buffer) {
      g.Buffer = {
        from(value, encoding) {
          if (encoding === "base64url") {
            const bytes2 = decodeBase64Url(String(value));
            return { toString: (_enc) => new TextDecoder().decode(bytes2) };
          }
          const bytes = new TextEncoder().encode(String(value));
          return {
            toString: (enc) => enc === "base64url" ? encodeBase64Url(bytes) : new TextDecoder().decode(bytes)
          };
        }
      };
    }
    if (!g.process) g.process = { pid: 1, platform: "browser", env: {} };
    g.__kinoraPluginStorage = host.storage;
  }
  function makeFetch(host) {
    const fetchImpl = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const headers = {};
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((value, key) => headers[key] = value);
        } else if (Array.isArray(init.headers)) {
          for (const [key, value] of init.headers) headers[key] = value;
        } else {
          for (const [key, value] of Object.entries(init.headers)) headers[key] = String(value);
        }
      }
      const run = host.fetch(url, { headers });
      const raw = await new Promise((resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new Error("The request was aborted."));
          return;
        }
        let settled = false;
        const finish = (fn) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener("abort", onAbort);
          fn();
        };
        const onAbort = () => finish(() => reject(new Error("The request was aborted.")));
        signal?.addEventListener("abort", onAbort, { once: true });
        run.then(
          (value) => finish(() => resolve(value)),
          (error) => finish(() => reject(error instanceof Error ? error : new Error(String(error))))
        );
      });
      const bytes = new TextEncoder().encode(raw.body);
      return {
        ok: raw.status >= 200 && raw.status < 300,
        status: raw.status,
        url: raw.url || url,
        headers: {
          get(name) {
            return name.toLowerCase() === "content-type" ? raw.contentType : null;
          }
        },
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
        async text() {
          return raw.body;
        },
        async json() {
          return JSON.parse(raw.body);
        }
      };
    };
    return fetchImpl;
  }
  function archiveTorrentFile(metadata) {
    return metadata.files.find((f) => (f.format ?? "").toLowerCase() === "archive bittorrent") ?? metadata.files.find((f) => f.name.toLowerCase().endsWith("_archive.torrent"));
  }
  function archiveVideoFiles(metadata) {
    return metadata.files.filter((f) => isVideoFile(f.name) && (Number(f.size) || 0) >= 5e4).sort((a, b) => fileScore(b, filenameOf(b.name), Number(b.size) || 0) - fileScore(a, filenameOf(a.name), Number(a.size) || 0));
  }
  function archiveStreams(identifier, metadata, only) {
    const videos = only ? [only] : archiveVideoFiles(metadata).slice(0, 3);
    const direct = only ? [only] : archiveVideoFiles(metadata).slice(0, 2);
    const torrentFile = archiveTorrentFile(metadata);
    const streams = [];
    if (torrentFile) {
      for (const file of videos) {
        const filename = filenameOf(file.name);
        const quality = qualityLabel(file, filename);
        const size = Number(file.size) || 0;
        streams.push({
          name: `Open Streams Torrent
${quality}`,
          title: `${filename}
${formatSize(size)} \xB7 ${quality} \xB7 BitTorrent \xB7 Internet Archive`,
          url: archiveDownloadUrl(identifier, torrentFile.name),
          behaviorHints: { filename, ...size ? { videoSize: size } : {}, bingeGroup: `open-streams-torrent-${quality}` },
          "x-kinora": {
            kind: "torrent",
            quality,
            filename,
            ...size ? { size } : {},
            container: filename.split(".").pop()?.toLowerCase() ?? "",
            sourceName: "Internet Archive"
          }
        });
      }
    }
    for (const file of direct) {
      const filename = filenameOf(file.name);
      const quality = qualityLabel(file, filename);
      const size = Number(file.size) || 0;
      streams.push({
        name: `Open Streams Direct
${quality}`,
        title: `${filename}
${formatSize(size)} \xB7 ${quality} \xB7 HTTPS \xB7 Internet Archive`,
        url: archiveDownloadUrl(identifier, file.name),
        behaviorHints: { filename, ...size ? { videoSize: size } : {}, bingeGroup: `open-streams-direct-${quality}` },
        "x-kinora": {
          kind: "direct",
          quality,
          filename,
          ...size ? { size } : {},
          container: filename.split(".").pop()?.toLowerCase() ?? "",
          sourceName: "Internet Archive"
        }
      });
    }
    return streams;
  }
  function siteStreamsToKinora(hits, limit = 15) {
    const streams = [];
    const seen = /* @__PURE__ */ new Set();
    for (const hit of hits) {
      if (seen.has(hit.infoHash)) continue;
      seen.add(hit.infoHash);
      const filename = hit.title;
      const ext = /\.(mp4|m4v|webm|mkv|mov|avi|ogv|ts)$/i.exec(filename)?.[1]?.toLowerCase() ?? "torrent";
      streams.push({
        name: `${hit.siteName}
${hit.quality}`,
        title: `${filename}
${formatSize(hit.size)} \xB7 ${hit.quality} \xB7 BitTorrent \xB7 ${hit.siteName}${hit.seeders !== void 0 ? ` \xB7 ${hit.seeders} seeds` : ""}`,
        url: buildMagnetUri(hit.infoHash, filename),
        behaviorHints: {
          filename,
          ...hit.size ? { videoSize: hit.size } : {},
          bingeGroup: `open-streams-site-${hit.siteId}-${hit.quality}`
        },
        "x-kinora": {
          kind: "torrent",
          quality: hit.quality,
          filename,
          ...hit.size ? { size: hit.size } : {},
          container: ext,
          sourceName: hit.siteName
        }
      });
      if (streams.length >= limit) break;
    }
    return streams;
  }
  function episodesFor(identifier, metadata) {
    const series = curatedSeries(identifier);
    if (!series) return [];
    const files = metadata.files.map((file, index) => ({
      index,
      path: file.name,
      length: Number(file.size) || 0
    }));
    return buildEpisodes(files, metadata.files, [series.name]);
  }
  function create(host) {
    installBrowserGlobals(host);
    const fetchImpl = makeFetch(host);
    const archive = new ArchiveClient({ fetch: fetchImpl });
    const sources = new CustomSources({ filePath: "kinora-open-streams-sources.json", fetch: fetchImpl });
    const indexers = new TorrentIndexers({ fetch: fetchImpl });
    const subtitles = new OpenSubtitles({ fetch: fetchImpl });
    const findSites = async (query) => {
      try {
        return siteStreamsToKinora(await indexers.search(query));
      } catch {
        return [];
      }
    };
    const manifestBody = () => manifest(sources.list(), { subtitles: true });
    const catalog = async (type, id, search, skip, genre = "") => {
      const rows = 24;
      if (type === "movie" && id === "cinema-movies" || type === "series" && id === "cinema-series") {
        return cinemaCatalog(fetchImpl, type, search, skip, rows);
      }
      if (type === "movie" && id === CATALOG_MOVIES_POPULAR || type === "series" && id === CATALOG_SERIES_POPULAR) {
        return combinedCatalog(fetchImpl, type, search, skip, rows, (offset) => type === "movie" ? catalogForArchive(search, offset, rows) : curatedSeriesCatalog(archive, { sort: "popular", search, skip: offset, rows }), genre);
      }
      if (id.startsWith("custom-")) {
        if (type !== "movie") return { metas: [] };
        return sources.catalog(id.slice("custom-".length), { search, skip, rows });
      }
      if (type === "movie" && id === "open-streams") {
        return catalogForArchive(search, skip, rows);
      }
      if (type === "movie" && id === CATALOG_MOVIES_NEWEST || type === "series" && id === CATALOG_SERIES_NEWEST) {
        const archiveCatalog = type === "movie" ? curatedMoviesCatalog : curatedSeriesCatalog;
        return combinedCatalog(
          fetchImpl,
          type,
          search,
          skip,
          rows,
          (offset) => archiveCatalog(archive, { sort: "newest", search, skip: offset, rows }),
          genre,
          true
        );
      }
      throw new Error("unknown catalog");
    };
    const catalogForArchive = async (search, skip, rows) => {
      const result = await archive.search({ text: search, skip, rows });
      return { metas: result.docs.map((doc) => {
        const id = `ia:${String(doc.identifier)}`;
        const poster = `https://archive.org/services/img/${encodeURIComponent(String(doc.identifier))}`;
        const year = parseYear(doc.year);
        return {
          id,
          type: "movie",
          name: cleanText(doc.title, 160) || String(doc.identifier),
          poster,
          background: poster,
          description: cleanText(doc.description, 360) || void 0,
          releaseInfo: year ? String(year) : void 0,
          posterShape: "poster",
          behaviorHints: { defaultVideoId: id }
        };
      }), cacheMaxAge: 600, staleRevalidate: 3600 };
    };
    const meta = async (type, id) => {
      if (id.startsWith("tt")) return cinemaMeta(fetchImpl, type, id);
      if (id.startsWith("cs:")) return sources.metaForItem(id);
      const identifier = identifierFromItemId(id);
      if (!identifier) throw new Error("unknown item id");
      if (type === "series") {
        const series = curatedSeries(identifier);
        if (!series) throw new Error("unknown series");
        const metadata2 = await archive.metadata(identifier);
        if (!isCuratedSeriesItem(identifier, metadata2)) throw new Error("not an open series");
        const episodes = episodesFor(identifier, metadata2);
        if (episodes.length === 0) throw new Error("no episodes");
        return metaResponse(identifier, metadata2, { type: "series", name: series.name, year: series.year, episodes });
      }
      const metadata = await archive.metadata(identifier);
      return metaResponse(identifier, metadata);
    };
    const streams = async (type, id) => {
      if (id.startsWith("tt")) {
        const query = await cinemaStreamQuery(fetchImpl, type, id);
        return { streams: query ? await findSites(query) : [], cacheMaxAge: 300 };
      }
      if (id.startsWith("cs:")) {
        const parsed = parseCustomItemId(id);
        if (!parsed) return { streams: [] };
        const base = await sources.streamsForItem(id);
        let extra = [];
        try {
          const details2 = await sources.metaForItem(id);
          extra = await findSites({ title: details2.meta.name, year: parseYear(details2.meta.releaseInfo), type: "movie" });
        } catch {
        }
        return { streams: [...base.streams, ...extra], cacheMaxAge: 300 };
      }
      if (type === "series") {
        const parsed = parseSeriesRequestId(id);
        if (!parsed) return { streams: [] };
        const series = curatedSeries(parsed.identifier);
        if (!series) return { streams: [] };
        const metadata2 = await archive.metadata(parsed.identifier);
        if (!isCuratedSeriesItem(parsed.identifier, metadata2)) return { streams: [] };
        const ep = episodesFor(parsed.identifier, metadata2).find(
          (e) => e.season === parsed.season && e.episode === parsed.episode
        );
        if (!ep) return { streams: [] };
        const archiveFile = metadata2.files.find((f) => filenameOf(f.name) === ep.filename);
        const own2 = archiveFile ? archiveStreams(parsed.identifier, metadata2, archiveFile) : [];
        const archiveTorrents = own2.filter((s) => s["x-kinora"].kind === "torrent");
        const archiveDirect = own2.filter((s) => s["x-kinora"].kind !== "torrent");
        const site2 = await findSites({
          title: series.name,
          year: series.year,
          type: "series",
          season: parsed.season,
          episode: parsed.episode
        });
        return { streams: [...archiveTorrents, ...site2, ...archiveDirect], cacheMaxAge: 300 };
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
      addSource: (input) => ({ source: sources.add(input) }),
      updateSource: (id, input) => ({ source: sources.update(id, input) }),
      deleteSource: (id) => ({ ok: sources.remove(id) }),
      previewSource: (input) => sources.preview(input),
      async subtitles(query) {
        return { subtitles: await subtitles.search(query) };
      }
    };
  }
  return __toCommonJS(entry_exports);
})();
