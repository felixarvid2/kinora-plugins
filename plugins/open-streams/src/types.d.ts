// Minimal declarations for the two WebTorrent packages we use. They ship no
// TypeScript types that match the runtime API closely enough, and the add-on
// only touches a small, well-known part of each.

declare module "webtorrent" {
  import type { Readable } from "node:stream";

  export interface TorrentFile {
    name: string;
    path: string;
    length: number;
    createReadStream(opts?: { start?: number; end?: number }): Readable;
    select(priority?: number): void;
    deselect(): void;
  }

  export interface Torrent {
    infoHash: string;
    name: string;
    length: number;
    files: TorrentFile[];
    ready: boolean;
    destroyed: boolean;
    numPeers: number;
    downloaded: number;
    on(event: string, listener: (...args: any[]) => void): this;
    once(event: string, listener: (...args: any[]) => void): this;
    off(event: string, listener: (...args: any[]) => void): this;
    destroy(opts?: { destroyStore?: boolean }, cb?: (err?: Error | null) => void): void;
  }

  export interface WebTorrentOptions {
    maxConns?: number;
    nodeId?: string | Uint8Array;
    peerId?: string | Uint8Array;
    tracker?: boolean | Record<string, unknown>;
    dht?: boolean | Record<string, unknown>;
    lsd?: boolean;
    utPex?: boolean;
    natUpnp?: boolean | string;
    natPmp?: boolean;
    webSeeds?: boolean;
    utp?: boolean;
    blocklist?: string[];
    downloadLimit?: number;
    uploadLimit?: number;
  }

  export interface AddTorrentOptions {
    path?: string;
    announce?: string[];
    urlList?: string[];
    maxWebConns?: number;
    deselect?: boolean;
    destroyStoreOnDestroy?: boolean;
    strategy?: "rarest" | "sequential";
    storeCacheSlots?: number;
  }

  export default class WebTorrent {
    constructor(opts?: WebTorrentOptions);
    on(event: string, listener: (...args: any[]) => void): this;
    add(torrentId: string | Uint8Array, opts?: AddTorrentOptions, cb?: (torrent: Torrent) => void): Torrent;
    remove(torrentId: string | Torrent, opts?: { destroyStore?: boolean }, cb?: (err?: Error | null) => void): Promise<void>;
    destroy(cb?: (err?: Error | null) => void): void;
  }
}

declare module "parse-torrent" {
  export interface ParsedTorrentFile {
    name: string;
    path: string;
    length: number;
    offset: number;
  }

  export interface ParsedTorrent {
    infoHash: string;
    name: string;
    length: number;
    files: ParsedTorrentFile[];
  }

  export default function parseTorrent(torrent: Uint8Array | string): Promise<ParsedTorrent>;
}
