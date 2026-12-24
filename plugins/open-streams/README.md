# Open Streams

Runs inside Kinora as a stream plugin, and also as a Stremio-protocol add-on for other clients: public-domain and openly licensed films and series from the Internet Archive, plus live searches of the torrent sites Torrentio scrapes and other public indexers. It finds the Archive's own BitTorrents, plays the chosen video file through a range server (Kinora's built-in BitTorrent client in the plugin, WebTorrent in the add-on), keeps a direct HTTPS link as a fallback, and serves subtitles from OpenSubtitles.

## Inside Kinora (no server)

For Cinemeta, use Open Streams 0.2.3 or later. If the bundled version is older, install the updated folder manually. Movies and Series show Cinemeta first under Popular, followed by Internet Archive results. Newest lists Cinemeta releases by date before Internet Archive titles. Genre filters require a compatible Kinora app and use Cinemeta only.

Kinora versions after 0.2.0 have Open Streams inside, on Android and desktop: open **Streams** (on Android phones and TVs: **More → Streams**) and press **Install**. Nothing has to be downloaded or unpacked.

Kinora 0.2.0 refuses to run the script of an installed stream plugin, so it needs an update or the Node add-on.

It can also be installed from a folder:

1. Download `open-streams-kinora-plugin-0.2.3.zip` from the release and unpack it. The folder holds `kinora-plugin.toml` and `plugin.js`.
2. In Kinora open **Plugins → Install plugin…**, choose that folder, tick **Send requests to any site** and install.
3. Open **Streams** (on Android phones and TVs: **More → Streams**). The page detects the plugin, shows "Running inside Kinora · no server needed", and serves catalogs, metadata, streams, custom pages and "Find subtitles…" from the same bundle.

Kinora starts its built-in BitTorrent client for torrent sources and hands mpv a loopback range URL; direct Internet Archive HTTPS streams play directly. The plugin bundle is built from `kinora/entry.ts` with `npm run build:plugin` and reuses the same modules as the add-on. Kinora requires the wildcard network permission (`network = ["*"]`), which the installer shows before anything is allowed.

The rest of this file describes the Node add-on. The catalogs, indexers, subtitle lookup and custom pages are the same in both.

The Internet Archive catalogs are limited to open content. The optional torrent indexers use the same providers and streaming mechanics as a Torrentio-style add-on, without Torrentio's central database or debrid services; see [Torrent indexers](#torrent-indexers).

## Quick start

Needs Node.js 22 or newer.

```sh
npm install
npm start
```

Or run it without building:

```sh
npm run dev
```

The add-on listens on `http://127.0.0.1:8787`:

- Add-on URL for Stremio-compatible clients: `http://127.0.0.1:8787/manifest.json`
- Kinora's **Streams** page uses the base URL `http://127.0.0.1:8787`.
- Health check: `http://127.0.0.1:8787/health`

`open-streams-0.2.3.zip` is the Node add-on, not the Kinora plugin. To install inside Kinora use `open-streams-kinora-plugin-0.2.3.zip` (see "Inside Kinora" above). To use the add-on from Kinora, run it and open **Streams**.

To use it from Kinora on Android, start the add-on on a computer on the same network with `npm start -- --host 0.0.0.0` and enter `http://<computer-ip>:8787` in Kinora's Streams page. Loopback, private LAN addresses (`10.x`, `172.16–31.x`, `192.168.x`, `100.64–127.x`) and `*.local` names are accepted. On an emulator `10.0.2.3:8787` or `adb reverse tcp:8787 tcp:8787` reaches the computer too.

### Options

| Option | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `--host` | `KINORA_ADDON_HOST` | `127.0.0.1` | Address to bind to. Keep it on loopback unless another device really needs the add-on. |
| `--port` | `KINORA_ADDON_PORT` | `8787` | Port to bind to. `0` picks a free port. |
| `--cache` | `KINORA_ADDON_CACHE` | `<tmp>/kinora-open-streams` | Where WebTorrent writes pieces. Kept between plays so a film is not downloaded twice. |
| `--public-url` | `KINORA_ADDON_PUBLIC_URL` | derived from host and port | Base URL that stream links handed to the player should use. Set this when the add-on is reached through a different address. |
| `--sources` | `KINORA_ADDON_SOURCES` | `~/.config/kinora-open-streams/sources.json` | Where user-added pages to scrape are stored. |
| `--sites` | `KINORA_ADDON_SITES` | all Torrentio providers | Comma-separated provider ids to query, or `off` to disable the torrent indexers. |
| `--subtitles` | `KINORA_ADDON_SUBTITLES` | `on` | Set to `off` to disable the OpenSubtitles subtitle resource. |

## Catalogs

| Catalog | Type | Source | Order |
| --- | --- | --- | --- |
| `movies-popular` | `movie` | Live Archive search across `feature_films`, `prelinger` and `animationandcartoons`, plus the verified open films in `src/curated.ts`. Searchable. | Most downloaded first. |
| `movies-newest` | `movie` | The verified open films in `src/curated.ts` (Blender open movies and similar). Searchable. | Release year, newest first. |
| `series-popular` | `series` | The verified series in `src/curated.ts`. Searchable. | Most downloaded first. |
| `series-newest` | `series` | The same series. Searchable. | Release year, newest first. |

A live Archive search only returns items that:

1. are in one of the open film collections above;
2. have `mediatype:movies`;
3. have an `Archive BitTorrent`;
4. carry a `creativecommons.org` or `publicdomain` licence URL.

The hand-checked list covers open works that live in other Archive collections (`opensource_movies`, for example). A series is only served if it is on that list and carries an open licence. Episode numbers are read from the item's file names (`S01E02`, `1x02`, `Ep 2`, `season 1/02.mp4`, and so on), format variants of one episode are collapsed to the best file, and each episode maps to its own file inside the item's torrent.

### Quality

Every stream has a quality label derived from the Archive's own width/height metadata, with the file name as a fallback. Streams are sorted best first. A title can offer several qualities at once; for example, the 4K Big Buck Bunny item offers a 4K MKV torrent and a 480p MP4 fallback. Kinora's Streams page shows chips for `All`, `4K`, `1080p`, `720p` and `480p`, plus any other quality that particular title has. A quality that does not exist for the title says so and links back to all sources.

Most public-domain films on the Archive are SD. HD and 4K sources exist mostly among the newer open films on the verified list.

## Torrent indexers

Every stream request for an Archive film, an Archive series episode or a page you added also searches the 35 built-in torrent providers: the 28 from Torrentio 0.0.15 plus seven additional public indexers.

- **General (Torrentio)** — YTS, EZTV, RARBG, 1337x, EXT, ThePirateBay, KickassTorrents, TorrentGalaxy, UIndex, Knaben, MagnetDL
- **Anime (Torrentio)** — HorribleSubs, NyaaSi, AnimeTosho, TokyoTosho, AniDex, nekoBT
- **Regional (Torrentio)** — Rutor, Rutracker (Russian), Comando, BluDV, MicoLeaoDublado (Portuguese), Torrent9 (French), ilCorSaRoNeRo (Italian), MejorTorrent, Wolfmax4k, Cinecalidad (Spanish), BestTorrents (Polish)
- **Additional general** — Bitsearch (the former SolidTorrents), Torrents-CSV, LimeTorrents, TheRARBG, BTDigg (DHT search)
- **Additional anime** — AniRena, SubsPlease

The first 28 and their order come from Torrentio's provider table; the rest are public sites that work with direct scraping and add coverage where the Torrentio list has closed or blocked sites. The live scrapers live in [`src/torrentSites.ts`](src/torrentSites.ts). The add-on searches them directly (JSON APIs for YTS, ThePirateBay, Knaben, Bitsearch, Torrents-CSV and SubsPlease, RSS for NyaaSi and TokyoTosho, HTML search/detail pages for the rest, and AniRena's magnet redirect) instead of keeping an index. Matching titles are filtered by the film's title and year, or by `SxxEyy` for an episode, then deduplicated by info hash and sorted by seeders and quality. Up to 15 indexer streams are added after the Archive torrents and before the HTTPS fallback.

Some of these sites block automated requests with Cloudflare, change domains or are closed (RARBG closed in 2023, HorribleSubs in 2021); each site runs on its own and a failure only loses that site's results. Individual requests time out after 4.5 s, the whole lookup after 7 s, and answers are cached for five minutes. The `--sites` option takes a comma-separated list of ids (for example `--sites yts,thepiratebay,1337x,bitsearch,subsplease`) or `off`; `/sites` shows which providers are enabled.

Indexer results are magnet links. The add-on opens each magnet with WebTorrent when the player asks for a range, picks the requested episode from a multi-file torrent when it can, and serves the file through the same local range endpoint as Archive torrents. Pieces from indexer magnets are cached the same way under `--cache/magnet-<hash>`, and the same 20-minute idle stop applies.

The sites are third-party services with their own content and rules. Only use them where you have the right to access the material, and follow the laws in your country.

## Subtitles

The add-on declares Stremio's `subtitles` resource for its `ia:` and `cs:` ids, the same mechanism Stremio uses with the OpenSubtitles v3 add-on alongside Torrentio. For a request such as `/subtitles/movie/ia:<identifier>.json` or `/subtitles/series/ia:<identifier>:<season>:<episode>.json`, it:

1. Reads the film or episode metadata (Archive metadata, a curated series, or a saved custom page) to get its title and year.
2. Uses an IMDb id already in the Archive metadata if there is one, otherwise looks the title and year up in Stremio's Cinemeta catalog.
3. Queries the official `https://opensubtitles-v3.strem.io` subtitle endpoint for that IMDb id (and season/episode for a series), forwarding Stremio's `videoHash`, `videoSize` and `filename` extras when present.
4. Returns Stremio subtitle objects with `id`, `url`, `lang` and a `label` that includes the language and release name. Subtitle URLs are the `subs*.strem.io` downloads from OpenSubtitles; entries are deduplicated and capped at 200.

The lookup uses no account or API key. Title lookups are cached for 30 minutes and subtitle answers for 10 minutes; a failed lookup returns an empty subtitle list instead of breaking playback. Turn it off with `--subtitles off`. Subtitles are provided by OpenSubtitles and their uploaders; check that their licences and terms suit your use.

## Pages you add

The add-on can scrape pages the user chooses on top of the Internet Archive catalogs. Recipes are stored in a JSON file (see `--sources` above) and can also be managed from Kinora's **Streams** page or the `/sources` HTTP routes.

```json
{
  "sources": [
    {
      "id": "openfilms",
      "name": "Open Films",
      "type": "movie",
      "url": "https://example.org/films?q={search}&page={page}",
      "itemSelector": "article.film",
      "titleSelector": "h2 a",
      "linkSelector": "h2 a",
      "posterSelector": "img",
      "descriptionSelector": "p.summary",
      "yearSelector": ".year",
      "streamSelector": "video source, a[href$='.mp4']",
      "streamAttribute": "src",
      "streamRegex": "https?://\\S+\\.mp4"
    }
  ]
}
```

- `url` is the list page, or a single item page when `itemSelector` is omitted. `{search}` is replaced with the encoded search text and `{page}` with a 1-based page number when present; without `{search}`, searches filter the scraped titles locally.
- `itemSelector` picks one item per match. The title falls back to a heading, image alt text or link text; the link falls back to the first link in the item; the poster falls back to `og:image` on a single-item page. Description and year are optional.
- `streamSelector` (with optional `streamAttribute`, default `src`/`href`/`data-*`) and `streamRegex` (group 1 or the whole match is the URL) say where the video links are. Leave both empty to find `<video>`/`source`/video-file links automatically, including escaped links in script tags.
- `type` is `movie` for now; series are not supported for custom pages.
- Item addresses must stay on the same site (ignoring `www.`) as the recipe. Pages are capped at 2 MiB and fetched with a 15 s timeout; responses are cached for five minutes.
- Each recipe appears in the manifest as a catalog with id `custom-<id>` (type `movie`) and uses the `cs:` item id prefix (`cs:<sourceId>:<base64url(itemUrl)>`).
- The recipe belongs to the user. Only add pages you have the right to use and follow the site's terms.

## HTTP surface

| Route | Answer |
| --- | --- |
| `GET /manifest.json` | Add-on manifest: `movie` and `series`, six built-in catalogs (including searchable Cinemeta metadata lists `cinema-movies` and `cinema-series` with `tt` IDs), one `custom-<id>` catalog per added page, `ia:` and (when pages are added) `cs:` id prefixes. |
| `GET /catalog/:type/:id.json` | Catalog previews (`meta` preview objects). |
| `GET /catalog/:type/:id/search=...&skip=...json` | Same, filtered and paged. Query-string parameters work too. |
| `GET /meta/:type/:id.json` | Film metadata, or series metadata with a `videos` episode list. |
| `GET /subtitles/:type/:id.json` | Stremio subtitle objects (`id`, `url`, `lang`, `label`) for an Archive or custom-page item or series episode. Accepts the optional Stremio path extras `videoHash=...&videoSize=...&filename=...`. |
| `GET /stream/movie/ia:<identifier>.json` | Up to three Archive torrent streams, up to 15 torrent indexer streams, then up to two direct HTTPS streams. |
| `GET /stream/series/ia:<identifier>:<season>:<episode>.json` | The same for one episode's file, with indexer results searched by show title and `SxxEyy`. |
| `GET /torrent/:identifier/:fileIndex` | The torrent file as an HTTP range stream (`206 Partial Content`). This is what the player opens. |
| `GET /torrent/magnet/:infoHash?dn=...&s=...&e=...` | A magnet torrent from an indexer as the same HTTP range stream. `dn` is the display name and `s`/`e` pick an episode in a multi-file torrent. |
| `GET /sites` | The enabled Torrentio-style indexers. |
| `GET /health` | Liveness, the number of active torrents, the number of custom pages, the number of enabled indexers and whether subtitles are enabled. |
| `GET /sources` | The saved page recipes. |
| `POST /sources` | Add a page recipe (`{ name, url, itemSelector, ... }`); answers `201 { source }`. |
| `GET /sources/:id` | One saved recipe. |
| `PUT /sources/:id` | Replace one recipe. |
| `DELETE /sources/:id` | Remove one recipe. |
| `POST /sources/preview` | Test an unsaved recipe: returns up to five scraped items and the first item's streams. |

All answers carry CORS headers. The `/sources` routes answer only requests without an `Origin` header or from Kinora's webview or a loopback origin, so a website cannot add pages or use the preview route to fetch other sites. `x-kinora` on meta and stream objects is an optional extension for Kinora's UI; standard Stremio clients can ignore it.

The torrent endpoint accepts a single `Range: bytes=start-end`, `bytes=start-` or `bytes=-suffix` header, answers `HEAD`, and returns `416` with `Content-Range: bytes */<size>` for an unsatisfiable range.

## How streaming works

1. `/stream/...` reads the item's metadata and its small `_archive.torrent` file, parses the file list with `parse-torrent`, and builds stream objects. No torrent is started at this point.
2. When the player opens `/torrent/<id>/<fileIndex>`, the add-on adds the torrent to a WebTorrent client with no files selected. The cache folder is the torrent's output path.
3. The player's range request creates `file.createReadStream({ start, end })`. WebTorrent prioritises those pieces. Internet Archive torrents carry BEP 19 web seeds (`url-list`) pointing at archive.org, which is where most of the data comes from; peers can contribute too.
4. Pieces are piped to the player as they arrive and written to the cache folder. The torrent stops after 20 idle minutes; the cached pieces stay, so the next play resumes from disk. Stop the process and remove the cache folder to reclaim the space.

`createReadStream`'s `end` is inclusive, `Content-Range` is inclusive too, and the response length is `end - start + 1`.

For a torrent indexer stream, `/stream/...` queries the enabled sites without starting a torrent. When the player opens `/torrent/magnet/<infoHash>`, the add-on adds the magnet to WebTorrent, waits for its metadata, chooses the episode file (or the largest video file) and streams the requested range from the swarm. The magnet cache is kept under `--cache/magnet-<hash>`.

## Tests

```sh
npm test          # 71 unit, scraper-fixture, subtitle-fixture and HTTP tests, no network needed
npm run typecheck
npm run smoke     # live: catalogs, search, 4K source, series episodes, real BitTorrent range reads
```

The smoke test needs network access and takes roughly 15–30 seconds. It reads a few kilobytes from a popular film, a 4K film and a series episode. The `npm test` fixture tests replace the torrent sites, Cinemeta and OpenSubtitles with fake JSON, RSS and HTML pages, so they do not depend on any external service being up.

## Limits and notes

- The Archive's licence metadata is uploader-supplied. The collection and curation filters cut down on abuse, but they cannot prove that an upload is lawful in every country.
- The verified newest-films and series lists are deliberately short. They are easy to extend in `src/curated.ts` after checking an item's licence and files.
- Custom pages are scraped as the user configures them. The add-on does not check their licences or terms; that is the user's responsibility.
- The torrent indexers are live scrapers of third-party sites. Sites can block requests, change markup or host tracker domains that disappear; that is why each site fails independently and results are cached briefly. The list mirrors Torrentio's provider table plus additional public indexers, not a guarantee that every site is reachable or legal where you live.
- Player-facing stream URLs always stay on the add-on (`/torrent/...`). Magnet links are opened by the add-on's WebTorrent client, not handed to the player.
- The add-on does not upload to other peers beyond what WebTorrent normally does while a torrent is active.
- Subtitles come from OpenSubtitles through the official Stremio add-on endpoint, with title resolution through Stremio's Cinemeta catalog. Both are third-party services; if either is unreachable or has no matching entry, the subtitle list is simply empty.
- There is no account, debrid service, telemetry or remote configuration.

## Licence

GPL-3.0-or-later.
