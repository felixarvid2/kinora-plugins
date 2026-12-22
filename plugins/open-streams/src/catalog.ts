// Catalog builders. Popular Movies comes from the live Archive search;
// Newest Movies and both Series catalogs come from the hand-checked lists in
// `curated.ts`, enriched with the Archive's own metadata and download counts.

import {
  ArchiveClient,
  isCuratedFilmItem,
  isCuratedSeriesItem,
  parseYear,
  searchTokens,
  textValue,
  type ArchiveMetadata,
} from "./archive.js";
import { CURATED_FILMS, CURATED_SERIES } from "./curated.js";
import { previewFromMetadata, type CatalogResponse, type MetaPreview } from "./protocol.js";

export type CatalogSort = "popular" | "newest";

export interface CuratedCatalogParams {
  sort: CatalogSort;
  search?: string;
  skip?: number;
  rows?: number;
}

interface Entry {
  preview: MetaPreview;
  downloads: number;
  year: number;
  searchText: string;
}

function matches(entry: Entry, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  return tokens.every((token) => entry.searchText.includes(token));
}

function sortEntries(entries: Entry[], sort: CatalogSort): Entry[] {
  return entries.sort((a, b) => {
    if (sort === "newest") return b.year - a.year || b.downloads - a.downloads || a.preview.name.localeCompare(b.preview.name);
    return b.downloads - a.downloads || b.year - a.year || a.preview.name.localeCompare(b.preview.name);
  });
}

function paged(entries: Entry[], skip: number, rows: number): CatalogResponse {
  return {
    metas: entries.slice(skip, skip + rows).map((e) => e.preview),
    cacheMaxAge: 600,
    staleRevalidate: 3600,
  };
}

function archiveYear(meta: ArchiveMetadata): number {
  const d = ArchiveClient.details(meta);
  return d.year ?? 0;
}

function searchText(meta: ArchiveMetadata, name: string): string {
  const d = ArchiveClient.details(meta);
  return `${name} ${d.description} ${d.creator} ${d.year ?? ""}`.toLowerCase();
}

/** Newest Movies: verified open films, newest first (or most downloaded first). */
export async function curatedMoviesCatalog(archive: ArchiveClient, params: CuratedCatalogParams): Promise<CatalogResponse> {
  const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
  const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
  const tokens = searchTokens(params.search ?? "").map((t) => t.toLowerCase());
  const stats = await archive.stats(CURATED_FILMS.map((f) => f.identifier)).catch(() => new Map<string, number>());
  const settled = await Promise.allSettled(
    CURATED_FILMS.map(async (film): Promise<Entry | null> => {
      const meta = await archive.metadata(film.identifier);
      if (!isCuratedFilmItem(film.identifier, meta)) return null;
      const preview = previewFromMetadata(film.identifier, meta, { year: film.year });
      const year = archiveYear(meta) || film.year || parseYear(preview.releaseInfo) || 0;
      const entry: Entry = {
        preview: { ...preview, releaseInfo: year ? String(year) : undefined },
        downloads: stats.get(film.identifier) ?? 0,
        year,
        searchText: searchText(meta, preview.name),
      };
      return matches(entry, tokens) ? entry : null;
    }),
  );
  const entries = settled.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
  return paged(sortEntries(entries, params.sort), skip, rows);
}

/** Popular Series and Newest Series: verified classic/open series. */
export async function curatedSeriesCatalog(archive: ArchiveClient, params: CuratedCatalogParams): Promise<CatalogResponse> {
  const rows = Math.max(1, Math.min(params.rows ?? 24, 48));
  const skip = Math.max(0, Math.min(params.skip ?? 0, 480));
  const tokens = searchTokens(params.search ?? "").map((t) => t.toLowerCase());
  const stats = await archive.stats(CURATED_SERIES.map((s) => s.identifier)).catch(() => new Map<string, number>());
  const settled = await Promise.allSettled(
    CURATED_SERIES.map(async (series): Promise<Entry | null> => {
      const meta = await archive.metadata(series.identifier);
      if (!isCuratedSeriesItem(series.identifier, meta)) return null;
      const preview = previewFromMetadata(series.identifier, meta, { type: "series", name: series.name, year: series.year });
      const entry: Entry = {
        preview: { ...preview, releaseInfo: String(series.year) },
        downloads: stats.get(series.identifier) ?? 0,
        year: series.year,
        searchText: `${searchText(meta, series.name)} ${textValue(meta.metadata.subject)}`.toLowerCase(),
      };
      return matches(entry, tokens) ? entry : null;
    }),
  );
  const entries = settled.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
  return paged(sortEntries(entries, params.sort), skip, rows);
}
