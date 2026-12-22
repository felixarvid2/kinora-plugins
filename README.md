# Kinora plugins

Plugins and add-ons for [Kinora](https://github.com/felixarvid2/Kinora), a local-first media center for your desktop.

| Plugin | Kind | What it does |
| --- | --- | --- |
| [Open Streams](plugins/open-streams) | Stremio-protocol stream add-on | Browses public-domain and openly licensed films and series from the Internet Archive, and streams them over BitTorrent or HTTPS. |

## Open Streams

Open Streams is a small local HTTP server with a Kinora Streams page in front of it. It follows the Stremio add-on protocol (manifest, catalog, meta and stream resources), so other Stremio-compatible clients can use the manifest URL too:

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

The add-on has four catalogs:

- **Popular Movies** — the Archive's open film collections, sorted by downloads, with a live search.
- **Newest Movies** — hand-checked open films (Blender open movies and similar), newest first.
- **Popular Series** — verified public-domain and open series with their episodes.
- **Newest Series** — the same series, newest first.

Every source carries a quality label (`4K`, `1080p`, `720p`, `480p`, and so on). Torrent sources come first, with a direct HTTPS source from the Internet Archive as a fallback. For a series, pick an episode and then a source.

### What it indexes

Only items that carry a public-domain or Creative Commons licence **and** either live in one of the Archive's open film collections, or are on the small hand-checked list in [`plugins/open-streams/src/curated.ts`](plugins/open-streams/src/curated.ts). There are no scrapers for piracy indexers and no debrid or account integrations.

The Archive's licence fields are supplied by uploaders. They are a filter, not a legal guarantee. Check the rules where you live before you stream something.

### Development

```sh
cd plugins/open-streams
npm test          # unit and HTTP tests, no network needed
npm run smoke     # live check against archive.org and the BitTorrent swarm
npm run build     # compile to dist/
```

The detailed guide is in [`plugins/open-streams/README.md`](plugins/open-streams/README.md).

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE).
