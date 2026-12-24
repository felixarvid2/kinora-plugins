import { parseYear } from "./archive.js";
import type { TorrentSearchQuery } from "./torrentSites.js";
import type { CatalogResponse, MetaPreview, SeriesVideo } from "./protocol.js";

type Kind = "movie" | "series";
type Title = Partial<MetaPreview> & { genres?: string[]; released?: string; videos?: (Partial<SeriesVideo> & { name?: string; number?: number })[] };

async function request(fetchImpl: typeof fetch, path: string) {
  const response = await fetchImpl("https://v3-cinemeta.strem.io/" + path + ".json");
  if (!response.ok) throw new Error(`Cinemeta HTTP ${response.status}`);
  return await response.json() as { metas?: Title[]; meta?: Title };
}

function preview(type: Kind, item: Title): MetaPreview | undefined {
  if (!item?.id || !/^tt\d{5,10}$/.test(item.id) || !item.name || item.type !== type) return;
  const { id, name, poster, background, description, releaseInfo } = item;
  return { id, name, type, poster: poster ?? "", background, description, releaseInfo, posterShape: "poster" };
}

export async function cinemaCatalog(fetchImpl: typeof fetch, type: Kind, search: string, skip: number, rows: number, genre = "", newest = false): Promise<CatalogResponse> {
  const query = search.trim();
  // Cinemeta's year catalog uses "genre" for years, so filter its genres locally.
  const source = newest && !query ? "year" : "top";
  const suffix = query ? "/search=" + encodeURIComponent(query)
    : genre && !newest ? "/genre=" + encodeURIComponent(genre) : "";
  const paths = [`catalog/${type}/${source}${suffix}`];
  if (newest && genre && !query) paths.push(`catalog/${type}/top/genre=${encodeURIComponent(genre)}`);
  const pages = await Promise.allSettled(paths.map(path => request(fetchImpl, path)));
  if (pages.every(page => page.status === "rejected")) throw new Error("Cinemeta catalog unavailable");
  const metas = pages.flatMap(page => page.status === "fulfilled" ? page.value.metas ?? [] : []);
  const now = Date.now();
  const candidates = metas.filter(item =>
    (!genre || item?.genres?.includes(genre)) &&
    (!newest || !item?.released || Date.parse(item.released) <= now));
  if (newest) {
    const date = (item: Title) => Date.parse(item.released ?? "") || 0;
    candidates.sort((a, b) => date(b) - date(a));
  }
  const unique = new Map(candidates.map(item => [item?.id, item]));
  const titles = [...unique.values()].map(item => preview(type, item)).filter(item => item !== undefined);
  return { metas: titles.slice(skip, skip + rows), cacheMaxAge: 600 };
}

export async function cinemaMeta(fetchImpl: typeof fetch, type: Kind, id: string) {
  if (!/^tt\d{5,10}$/.test(id)) throw new Error("Invalid IMDb ID");
  const { meta } = await request(fetchImpl, `meta/${type}/${id}`);
  const item = meta && preview(type, meta);
  if (!item || item.id !== id) throw new Error("Unknown Cinemeta title");
  return { meta: {
    ...item,
    externalUrl: `https://www.imdb.com/title/${id}/`,
    videos: type === "series" ? (meta?.videos ?? []).flatMap((v): SeriesVideo[] => {
      const parts = v?.id?.split(":");
      const season = Number(v?.season ?? parts?.[1]);
      const episode = Number(v?.episode ?? v?.number ?? parts?.[2]);
      if (!Number.isInteger(season) || season < 0 || !Number.isInteger(episode) || episode < 0) return [];
      const title = v.title?.trim() || v.name?.trim() || `S${season}E${episode}`;
      return [{ id: `${id}:${season}:${episode}`, season, episode, title, overview: v.overview }];
    }) : undefined,
  }};
}

// Kinora selects movies-popular and series-popular by ID. Put Cinemeta
// first, then continue with Archive pages, whose offsets must be aligned.
export async function combinedCatalog(
  fetchImpl: typeof fetch, type: Kind, search: string, skip: number, rows: number,
  archivePage: (offset: number) => Promise<CatalogResponse>,
  genre = "", newest = false,
): Promise<CatalogResponse> {
  if (genre) return cinemaCatalog(fetchImpl, type, search, skip, rows, genre, newest);
  const cinema = await cinemaCatalog(fetchImpl, type, search, 0, skip + rows, "", newest)
    .catch(() => ({ metas: [] }));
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

export async function cinemaStreamQuery(
  fetchImpl: typeof fetch, type: Kind, id: string,
): Promise<TorrentSearchQuery | undefined> {
  const match = /^(tt\d{5,10})(?::(\d{1,4}):(\d{1,5}))?$/.exec(id);
  if (!match || (type === "series") !== (match[2] !== undefined)) return;
  const { meta } = await cinemaMeta(fetchImpl, type, match[1]!);
  const title = meta.name;
  const year = parseYear(meta.releaseInfo);
  if (type === "movie") return { type, title, year };
  return { type, title, year, season: Number(match[2]), episode: Number(match[3]) };
}
