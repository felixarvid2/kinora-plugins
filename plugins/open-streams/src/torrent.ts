// BitTorrent streaming through WebTorrent.
//
// A torrent is only added when a player asks for one of its files. WebTorrent
// understands BEP 19 web seeds, which is what Internet Archive's torrents use
// for most of their bandwidth; peers can contribute pieces too. Pieces are
// written below the cache folder and kept between plays, so a second play does
// not download the same film again.

import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import parseTorrent, { type ParsedTorrent } from "parse-torrent";
import WebTorrent, { type Torrent, type TorrentFile } from "webtorrent";
import { ArchiveClient, extensionOf, isVideoFile, isValidArchiveId } from "./archive.js";
import type { TorrentFileInfo } from "./protocol.js";

const READY_TIMEOUT_MS = 45_000;
const IDLE_MS = 20 * 60 * 1000;
const CLEANUP_EVERY_MS = 60_000;

const MIME_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  ogv: "video/ogg",
  avi: "video/x-msvideo",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  ts: "video/mp2t",
};

export function mimeTypeFor(name: string): string {
  return MIME_TYPES[extensionOf(name)] ?? "application/octet-stream";
}

export class TorrentError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "engine" | "timeout",
  ) {
    super(message);
    this.name = "TorrentError";
  }
}

export interface OpenedTorrentFile {
  file: TorrentFile;
  size: number;
  name: string;
  infoHash: string;
  createReadStream(start: number, end: number): NodeJS.ReadableStream;
}

interface Entry {
  torrent: Torrent;
  parsed: ParsedTorrent;
  lastUsed: number;
}

interface ParsedEntry {
  parsed: ParsedTorrent;
  expires: number;
}

export class TorrentEngine {
  private readonly client: WebTorrent;
  private readonly entries = new Map<string, Entry>();
  private readonly starting = new Map<string, Promise<Entry>>();
  private readonly parsedCache = new Map<string, ParsedEntry>();
  private readonly idleTimer: NodeJS.Timeout;
  private readonly cacheDir: string;

  constructor(
    private readonly archive: ArchiveClient,
    options: { cacheDir: string; idleMs?: number },
  ) {
    this.cacheDir = resolve(options.cacheDir);
    mkdirSync(this.cacheDir, { recursive: true });
    this.client = new WebTorrent({
      maxConns: 55,
      dht: true,
      tracker: true,
      webSeeds: true,
      utp: true,
    });
    this.client.on("error", (e: unknown) => console.error("[open-streams] WebTorrent client error:", errorMessage(e)));
    const idleMs = options.idleMs ?? IDLE_MS;
    this.idleTimer = setInterval(() => void this.reapIdle(idleMs), CLEANUP_EVERY_MS);
    this.idleTimer.unref();
  }

  get cacheFolder(): string {
    return this.cacheDir;
  }

  get activeTorrents(): number {
    return this.entries.size;
  }

  /** Parse the item's Archive BitTorrent without starting it. */
  async listFiles(identifier: string): Promise<TorrentFileInfo[]> {
    const parsed = await this.parsedTorrent(identifier);
    return parsed.files.map((file, index) => ({ index, path: file.path, length: file.length }));
  }

  private async parsedTorrent(identifier: string): Promise<ParsedTorrent> {
    if (!isValidArchiveId(identifier)) throw new TorrentError("bad Archive identifier", "not_found");
    const cached = this.parsedCache.get(identifier);
    if (cached && cached.expires > Date.now()) return cached.parsed;
    const { bytes } = await this.archive.torrent(identifier);
    let parsed: ParsedTorrent;
    try {
      parsed = await parseTorrent(bytes);
    } catch {
      throw new TorrentError("the Archive BitTorrent could not be read", "engine");
    }
    if (!parsed?.infoHash || !Array.isArray(parsed.files)) {
      throw new TorrentError("the Archive BitTorrent has no file list", "engine");
    }
    this.parsedCache.set(identifier, { parsed, expires: Date.now() + 30 * 60_000 });
    return parsed;
  }

  /** Open one video file of an item, starting its torrent if needed. */
  async open(identifier: string, fileIndex: number): Promise<OpenedTorrentFile> {
    const parsed = await this.parsedTorrent(identifier);
    const parsedFile = parsed.files[fileIndex];
    if (!Number.isInteger(fileIndex) || !parsedFile) throw new TorrentError("the torrent has no such file", "not_found");
    if (!isVideoFile(parsedFile.path) || parsedFile.length < 50_000) {
      throw new TorrentError("that torrent file is not a playable video", "not_found");
    }
    const entry = await this.ensureTorrent(identifier, parsed);
    const file = entry.torrent.files[fileIndex];
    if (!file) throw new TorrentError("the torrent has no such file", "not_found");
    entry.lastUsed = Date.now();
    return {
      file,
      size: file.length,
      name: file.name,
      infoHash: entry.torrent.infoHash,
      createReadStream: (start, end) => file.createReadStream({ start, end }),
    };
  }

  private async ensureTorrent(identifier: string, parsed: ParsedTorrent): Promise<Entry> {
    const existing = this.entries.get(identifier);
    if (existing && !existing.torrent.destroyed) return existing;
    if (existing) this.entries.delete(identifier);

    const pending = this.starting.get(identifier);
    if (pending) return pending;

    const start = this.startTorrent(identifier, parsed);
    this.starting.set(identifier, start);
    try {
      const entry = await start;
      this.entries.set(identifier, entry);
      return entry;
    } finally {
      this.starting.delete(identifier);
    }
  }

  private async startTorrent(identifier: string, parsed: ParsedTorrent): Promise<Entry> {
    const { bytes } = await this.archive.torrent(identifier);
    const torrent = this.client.add(Buffer.from(bytes), {
      path: this.cacheDir,
      deselect: true,
      destroyStoreOnDestroy: false,
      strategy: "sequential",
    });
    try {
      await waitUntilReady(torrent);
    } catch (e) {
      void this.client.remove(torrent, { destroyStore: false }).catch(() => undefined);
      if (e instanceof TorrentError) throw e;
      throw new TorrentError(`the torrent could not be started: ${errorMessage(e)}`, "engine");
    }
    if (torrent.files.length !== parsed.files.length) {
      void this.client.remove(torrent, { destroyStore: false }).catch(() => undefined);
      throw new TorrentError("the started torrent does not match its metadata", "engine");
    }
    torrent.on("error", (e: unknown) => {
      console.error(`[open-streams] torrent ${torrent.infoHash} error:`, errorMessage(e));
      this.entries.delete(identifier);
    });
    return { torrent, parsed, lastUsed: Date.now() };
  }

  private async reapIdle(idleMs: number): Promise<void> {
    const now = Date.now();
    for (const [identifier, entry] of [...this.entries]) {
      if (now - entry.lastUsed < idleMs) continue;
      this.entries.delete(identifier);
      try {
        await this.client.remove(entry.torrent, { destroyStore: false });
      } catch (e) {
        console.error("[open-streams] could not stop idle torrent:", errorMessage(e));
      }
    }
  }

  /** Stop every torrent and close the client (used by tests and shutdown). */
  async destroy(): Promise<void> {
    clearInterval(this.idleTimer);
    this.entries.clear();
    this.starting.clear();
    await new Promise<void>((resolveDestroy) => {
      try {
        this.client.destroy(() => resolveDestroy());
      } catch {
        resolveDestroy();
      }
    });
  }
}

function waitUntilReady(torrent: Torrent): Promise<void> {
  if (torrent.ready) return Promise.resolve();
  return new Promise<void>((resolveReady, rejectReady) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectReady(new TorrentError("the torrent did not become ready in time", "timeout"));
    }, READY_TIMEOUT_MS);
    timer.unref();
    const onReady = () => {
      cleanup();
      resolveReady();
    };
    const onError = (e: unknown) => {
      cleanup();
      rejectReady(e instanceof Error ? e : new Error(String(e)));
    };
    const cleanup = () => {
      clearTimeout(timer);
      torrent.off("ready", onReady);
      torrent.off("error", onError);
    };
    torrent.once("ready", onReady);
    torrent.once("error", onError);
  });
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
