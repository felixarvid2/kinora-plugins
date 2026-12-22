# Open Streams

A Stremio-protocol add-on for public-domain and openly licensed films and series from the Internet Archive. It finds the Archive's own BitTorrents, streams the chosen video file through a local range server backed by WebTorrent, and keeps a direct HTTPS link as a fallback.

It is the legal counterpart to a Torrentio-style stream add-on: the protocol and the streaming mechanics are the same, but the index is limited to open content.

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

### Options

| Option | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `--host` | `KINORA_ADDON_HOST` | `127.0.0.1` | Address to bind to. Keep it on loopback unless another device really needs the add-on. |
| `--port` | `KINORA_ADDON_PORT` | `8787` | Port to bind to. `0` picks a free port. |
| `--cache` | `KINORA_ADDON_CACHE` | `<tmp>/kinora-open-streams` | Where WebTorrent writes pieces. Kept between plays so a film is not downloaded twice. |
| `--public-url` | `KINORA_ADDON_PUBLIC_URL` | derived from host and port | Base URL that stream links handed to the player should use. Set this when the add-on is reached through a different address. |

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

## HTTP surface

| Route | Answer |
| --- | --- |
| `GET /manifest.json` | Add-on manifest: `movie` and `series`, four catalogs, `ia:` id prefix. |
| `GET /catalog/:type/:id.json` | Catalog previews (`meta` preview objects). |
| `GET /catalog/:type/:id/search=...&skip=...json` | Same, filtered and paged. Query-string parameters work too. |
| `GET /meta/:type/:id.json` | Film metadata, or series metadata with a `videos` episode list. |
| `GET /stream/movie/ia:<identifier>.json` | Up to three torrent streams, then up to two direct HTTPS streams. |
| `GET /stream/series/ia:<identifier>:<season>:<episode>.json` | The same for one episode's file. |
| `GET /torrent/:identifier/:fileIndex` | The torrent file as an HTTP range stream (`206 Partial Content`). This is what the player opens. |
| `GET /health` | Liveness and the number of active torrents. |

All answers carry CORS headers. `x-kinora` on meta and stream objects is an optional extension for Kinora's UI; standard Stremio clients can ignore it.

The torrent endpoint accepts a single `Range: bytes=start-end`, `bytes=start-` or `bytes=-suffix` header, answers `HEAD`, and returns `416` with `Content-Range: bytes */<size>` for an unsatisfiable range.

## How streaming works

1. `/stream/...` reads the item's metadata and its small `_archive.torrent` file, parses the file list with `parse-torrent`, and builds stream objects. No torrent is started at this point.
2. When the player opens `/torrent/<id>/<fileIndex>`, the add-on adds the torrent to a WebTorrent client with no files selected. The cache folder is the torrent's output path.
3. The player's range request creates `file.createReadStream({ start, end })`. WebTorrent prioritises those pieces. Internet Archive torrents carry BEP 19 web seeds (`url-list`) pointing at archive.org, which is where most of the data comes from; peers can contribute too.
4. Pieces are piped to the player as they arrive and written to the cache folder. The torrent stops after 20 idle minutes; the cached pieces stay, so the next play resumes from disk. Stop the process and remove the cache folder to reclaim the space.

`createReadStream`'s `end` is inclusive, `Content-Range` is inclusive too, and the response length is `end - start + 1`.

## Tests

```sh
npm test          # 38 unit and HTTP tests against a fake Archive upstream and a fake torrent provider
npm run typecheck
npm run smoke     # live: catalogs, search, 4K source, series episodes, real BitTorrent range reads
```

The smoke test needs network access and takes roughly 15–30 seconds. It reads a few kilobytes from a popular film, a 4K film and a series episode.

## Limits and notes

- The Archive's licence metadata is uploader-supplied. The collection and curation filters cut down on abuse, but they cannot prove that an upload is lawful in every country.
- The verified newest-films and series lists are deliberately short. They are easy to extend in `src/curated.ts` after checking an item's licence and files.
- Only HTTP(S) stream URLs are offered. Magnet-only sources are not supported because the add-on itself is the torrent client.
- The add-on does not upload to other peers beyond what WebTorrent normally does while a torrent is active.
- There is no account, debrid service, telemetry or remote configuration.

## Licence

GPL-3.0-or-later.
