// Verified open films and series used for the Newest catalogs, and for the
// TV section. Every identifier here was checked by hand: it carries an open
// licence and an Archive BitTorrent, and it is either a Blender open movie, a
// known open series, or a classic public-domain television series whose whole
// season sits in one Archive item.
//
// The Popular Movies catalog also searches the Archive's curated open film
// collections live; these identifiers are added to that query so that the
// open films people look for most are not missing from it.

export interface CuratedFilm {
  identifier: string;
  /** Used when the Archive item has no usable year field. */
  year?: number;
}

export interface CuratedSeries {
  identifier: string;
  name: string;
  year: number;
}

export const CURATED_FILMS: CuratedFilm[] = [
  { identifier: "youtube-aqz-KE-bpKQ", year: 2014 }, // Big Buck Bunny, 4K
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
  { identifier: "Glass_201703", year: 2015 },
];

export const CURATED_SERIES: CuratedSeries[] = [
  { identifier: "pioneer-one", name: "Pioneer One", year: 2010 },
  { identifier: "tateseason1", name: "Tate", year: 1960 },
  { identifier: "Bonanza_pd", name: "Bonanza", year: 1959 },
  { identifier: "SherlockHolmes1954", name: "The Adventures of Sherlock Holmes", year: 1954 },
  { identifier: "theloneranger_201705", name: "The Lone Ranger", year: 1949 },
];

const FILM_IDS = new Map(CURATED_FILMS.map((f) => [f.identifier, f]));
const SERIES_IDS = new Map(CURATED_SERIES.map((s) => [s.identifier, s]));

export function curatedFilm(identifier: string): CuratedFilm | undefined {
  return FILM_IDS.get(identifier);
}

export function curatedSeries(identifier: string): CuratedSeries | undefined {
  return SERIES_IDS.get(identifier);
}

export function isCuratedIdentifier(identifier: string): boolean {
  return FILM_IDS.has(identifier) || SERIES_IDS.has(identifier);
}

/** `identifier:(a OR b ...)` appended to the live open-film query. */
export function curatedIdentifierClause(): string {
  return `identifier:(${CURATED_FILMS.map((f) => `"${f.identifier}"`).join(" OR ")})`;
}
