import type { CatalogResponse, MetaPreview, SeriesVideo } from "./protocol.js";

type Kind = "movie" | "series";
type Title = Partial<MetaPreview> & { videos?: SeriesVideo[] };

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

export async function cinemaCatalog(fetchImpl: typeof fetch, type: Kind, search: string, skip: number, rows: number): Promise<CatalogResponse> {
  const query = search.trim();
  const suffix = query ? "/search=" + encodeURIComponent(query) : "";
  const { metas } = await request(fetchImpl, `catalog/${type}/top${suffix}`);
  const titles = (metas ?? []).map(item => preview(type, item)).filter(item => item !== undefined);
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
    videos: type === "series" ? meta?.videos?.filter(v => /^tt\d+:\d+:\d+$/.test(v.id)) : undefined,
  }};
}
