# Kinora plugins

Plugins and add-ons for [Kinora](https://github.com/felixarvid2/Kinora), a local-first media center for your desktop.

| Plugin | Kind | What it does |
| --- | --- | --- |
| [Open Streams](plugins/open-streams) | Kinora stream plugin and Stremio-protocol stream add-on | Browses public-domain and openly licensed films and series from the Internet Archive, streams them over BitTorrent or HTTPS, searches the torrent indexers Torrentio scrapes and other public sites, finds subtitles through OpenSubtitles, and lets the user add pages of their own to scrape. Runs inside Kinora with no separate server, or as a Node add-on for other clients. |

## Open Streams

Open Streams comes in two forms with the same catalogs, scrapers, subtitles and custom pages:

- **Kinora plugin** — comes with Kinora versions after 0.2.0: open **Streams** and press **Install**. `open-streams-kinora-plugin-0.2.3.zip` from the release can also be unpacked and installed through **Plugins → Install plugin…**. Kinora 0.2.0 refuses to run the script of an installed stream plugin, so it needs an update or the Node add-on. It runs inside Kinora; no Node server or computer on the network is needed. Kinora's built-in BitTorrent client handles torrent sources, and the player's "Find subtitles…" uses the same plugin.
- **Stremio-protocol add-on** — a small local Node HTTP server for other Stremio-compatible clients, and for older Kinora builds that only speak HTTP. It serves the manifest URL:

```
http://127.0.0.1:8787/manifest.json
```

Run it from a checkout:

```sh
cd plugins/open-streams
npm install
npm start
```

Then open **Streams** in Kinora. The defaults are `127.0.0.1:8787` and a cache folder under your operating system's temporary directory.

### Which zip to install

- `open-streams-kinora-plugin-0.2.3.zip` — unpack it and choose the folder in Kinora's **Plugins → Install plugin…**. It contains `kinora-plugin.toml` and `plugin.js`.
- `open-streams-0.2.3.zip` — the Node Stremio-platform add-on. Do **not** pass this to Plugins → Install plugin…; it has no `kinora-plugin.toml`. Run it with `npm start` and point Kinora's **Streams** page at `http://<computer>:8787`, or use it from another Stremio client.

### Android

The Kinora plugin works on Android with no server: open **More → Streams** and press **Install**. Kinora 0.2.0 and older cannot run it, but can instead run the Node add-on on a computer on the same network with `npm start -- --host 0.0.0.0` and enter `http://<computer-ip>:8787` on the Streams page. Loopback, private LAN addresses (`10.x`, `172.16–31.x`, `192.168.x`, `100.64–127.x`) and `*.local` names are accepted. On an emulator `10.0.2.3:8787` or `adb reverse tcp:8787 tcp:8787` reaches the computer too.

The add-on has six catalogs:

- **Popular Movies · Cinemeta** and **Popular Series · Cinemeta** — searchable mainstream titles with IMDb links and series episodes. Cinemeta provides metadata. Open Streams searches configured indexers for playback sources when you select a movie or episode. Searches in these lists go to v3-cinemeta.strem.io.

- **Popular Movies** — Cinemeta first, then the Archive’s open film collections, sorted by downloads, with a live search.
- **Newest Movies** — Cinemeta releases by date, then hand-checked open films.
- **Popular Series** — Cinemeta first, then verified public-domain and open series with their episodes.
- **Newest Series** — Cinemeta releases by date, then verified open series.

Every source carries a quality label (`4K`, `1080p`, `720p`, `480p`, and so on). Torrent sources come first, with a direct HTTPS source from the Internet Archive as a fallback. For a series, pick an episode and then a source.

### What it indexes

The Internet Archive catalogs only include items that carry a public-domain or Creative Commons licence **and** either live in one of the Archive's open film collections, or are on the small hand-checked list in [`plugins/open-streams/src/curated.ts`](plugins/open-streams/src/curated.ts).

On top of that, a stream lookup also searches the torrent sites Torrentio scrapes — YTS, EZTV, RARBG, 1337x, EXT, ThePirateBay, KickassTorrents, TorrentGalaxy, UIndex, Knaben, MagnetDL, HorribleSubs, NyaaSi, AnimeTosho, TokyoTosho, AniDex, nekoBT, Rutor, Rutracker, Comando, BluDV, MicoLeaoDublado, Torrent9, ilCorSaRoNeRo, MejorTorrent, Wolfmax4k, Cinecalidad and BestTorrents — plus seven more public indexers: Bitsearch (the former SolidTorrents), Torrents-CSV, LimeTorrents, TheRARBG, the DHT search BTDigg, and the anime trackers AniRena and SubsPlease. The 35 sites are queried live by title (and episode); matches come back as magnet streams through the add-on's own WebTorrent client, cached for five minutes and deduplicated by info hash. The list is defined in [`plugins/open-streams/src/torrentSites.ts`](plugins/open-streams/src/torrentSites.ts). Sites change domain, block automated requests or close down (RARBG closed in 2023), so a failing site simply drops out of the results for that lookup. Turn the indexers off with `--sites off` or `KINORA_ADDON_SITES=off`, or limit them to a comma-separated list of provider ids.

There are no debrid or account integrations. The Archive's licence fields are supplied by uploaders and the torrent sites carry material at the user's own risk. Check the rules where you live before you stream something.

Subtitles work the same way Stremio and Torrentio get them: the add-on declares Stremio's `subtitles` resource on its own item ids, resolves the film or episode title to an IMDb id through Stremio's Cinemeta catalog (or uses an IMDb id already present in the metadata), asks the official OpenSubtitles v3 add-on for tracks and returns Stremio subtitle objects with `id`, `url`, `lang` and `label`. Stremio passes `videoHash`, `videoSize` and `filename` extras, which are forwarded so exact releases can match. Disable the lookup with `--subtitles off` or `KINORA_ADDON_SUBTITLES=off`.

### Pages you add

The add-on can also scrape pages the user chooses. A page recipe is a name, a URL and a few CSS selectors (or a regular expression) for titles, posters and video links. Recipes are kept in `~/.config/kinora-open-streams/sources.json` (or the file given with `--sources` / `KINORA_ADDON_SOURCES`), and can be added, edited, tested and deleted from Kinora's **Streams** page. Each recipe becomes its own catalog (`custom-<id>`) in the manifest, and its items use the `cs:` id prefix.

The recipe belongs to the user, so only pages the user has the right to use should be added. The add-on fetches a page at most 2 MiB and only follows item links on the same site as the recipe; the full schema and HTTP API are in [`plugins/open-streams/README.md`](plugins/open-streams/README.md).

### Development

```sh
cd plugins/open-streams
npm test          # unit, scraper/subtitle fixture and HTTP tests, no network needed
npm run smoke     # live check against archive.org and the BitTorrent swarm
npm run build     # compile the Node add-on to dist/
npm run build:plugin  # bundle the Kinora plugin to plugin.js
```

The detailed guide is in [`plugins/open-streams/README.md`](plugins/open-streams/README.md).

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
