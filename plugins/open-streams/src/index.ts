#!/usr/bin/env node
// Command-line entry point for the Open Streams add-on.

import { tmpdir } from "node:os";
import { join } from "node:path";
import { ADDON_VERSION } from "./archive.js";
import { createAddon } from "./server.js";

interface CliOptions {
  host: string;
  port: number;
  cacheDir: string;
  publicUrl?: string;
  sourcesFile?: string;
  torrentSites?: string;
  subtitles?: string;
}

function usage(): string {
  return [
    "Kinora Open Streams — public-domain films from the Internet Archive, over BitTorrent or HTTPS",
    "",
    "Usage: node dist/index.js [options]",
    "",
    "Options:",
    "  --host <address>       Address to listen on (default: 127.0.0.1, or KINORA_ADDON_HOST)",
    "  --port <number>        Port to listen on (default: 8787, or KINORA_ADDON_PORT)",
    "  --cache <folder>       Where BitTorrent pieces are kept (default: <tmp>/kinora-open-streams)",
    "  --public-url <url>     URL players use to reach this add-on (default: from host and port)",
    "  --sources <file>       Where user-added pages to scrape are kept (default: config folder)",
    "  --sites <list|off>     Torrent indexer sites to query (default: all, or KINORA_ADDON_SITES)",
    "  --subtitles <on|off>   Search OpenSubtitles for subtitles (default: on, or KINORA_ADDON_SUBTITLES)",
    "  -h, --help             Show this help",
    "",
    "Environment: KINORA_ADDON_HOST, KINORA_ADDON_PORT, KINORA_ADDON_CACHE, KINORA_ADDON_PUBLIC_URL, KINORA_ADDON_SOURCES, KINORA_ADDON_SITES, KINORA_ADDON_SUBTITLES",
  ].join("\n");
}

function parseArgs(argv: string[]): CliOptions | null {
  const options: CliOptions = {
    host: process.env.KINORA_ADDON_HOST ?? "127.0.0.1",
    port: Number(process.env.KINORA_ADDON_PORT ?? 8787),
    cacheDir: process.env.KINORA_ADDON_CACHE ?? join(tmpdir(), "kinora-open-streams"),
    publicUrl: process.env.KINORA_ADDON_PUBLIC_URL,
    sourcesFile: process.env.KINORA_ADDON_SOURCES,
    torrentSites: process.env.KINORA_ADDON_SITES,
    subtitles: process.env.KINORA_ADDON_SUBTITLES,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      return value;
    };
    if (arg === "-h" || arg === "--help") return null;
    if (arg === "--host") options.host = next();
    else if (arg === "--port") options.port = Number(next());
    else if (arg === "--cache") options.cacheDir = next();
    else if (arg === "--public-url") options.publicUrl = next();
    else if (arg === "--sources") options.sourcesFile = next();
    else if (arg === "--sites") options.torrentSites = next();
    else if (arg === "--subtitles") options.subtitles = next();
    else throw new Error(`unknown option ${arg}`);
  }
  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error("--port must be a number between 0 and 65535");
  }
  return options;
}

async function main() {
  let options: CliOptions | null;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    console.error(usage());
    process.exitCode = 2;
    return;
  }
  if (!options) {
    console.log(usage());
    return;
  }
  const addon = createAddon({
    host: options.host,
    port: options.port,
    cacheDir: options.cacheDir,
    publicUrl: options.publicUrl,
    sourcesFile: options.sourcesFile,
    torrentSites: options.torrentSites,
    subtitles: options.subtitles,
  });
  await addon.listen();
  console.log(`Kinora Open Streams ${ADDON_VERSION}`);
  console.log(`  Add-on URL:     ${addon.url}/manifest.json`);
  console.log(`  Listening on:   ${options.host}:${addon.port}`);
  console.log(`  Stream cache:   ${options.cacheDir}`);
  if (addon.sources.filePath) console.log(`  Custom sources: ${addon.sources.filePath}`);
  console.log(`  Torrent sites:  ${addon.torrentSites ? `${addon.torrentSites.list().length} enabled` : "off"}`);
  console.log(`  Subtitles:      ${addon.subtitles ? "OpenSubtitles (via Cinemeta)" : "off"}`);
  console.log("Press Ctrl+C to stop.");

  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await addon.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
}

main().catch((e) => {
  console.error("Open Streams could not start:", e instanceof Error ? e.message : e);
  process.exit(1);
});
