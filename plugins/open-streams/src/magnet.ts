// BitTorrent magnet helpers shared by the indexer scrapers and WebTorrent.
//
// Indexers return info hashes either as 40 hex characters or as 32-character
// base32 (common in older RSS feeds). The add-on normalises both to lowercase
// hex before handing them to WebTorrent.

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// Public trackers are only used to find peers for a magnet that did not come
// with working announce URLs of its own.
export const PUBLIC_TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://opentracker.i2p.rocks:6969/announce",
];

function base32ToHex(value: string): string | null {
  const input = value.toUpperCase();
  let bits = 0;
  let accumulator = 0;
  const bytes: number[] = [];
  for (const char of input) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) return null;
    accumulator = (accumulator << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >>> bits) & 0xff);
    }
  }
  if (bytes.length !== 20) return null;
  return bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Normalise a 40-char hex or 32-char base32 BitTorrent v1 info hash. */
export function normalizeInfoHash(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^[a-f0-9]{40}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^[a-z2-7]{32}$/i.test(trimmed)) return base32ToHex(trimmed);
  return null;
}

export function isValidInfoHash(value: string): boolean {
  return /^[a-f0-9]{40}$/.test(value);
}

/** Read the v1 info hash and display name out of a magnet URI. */
export function parseMagnetUri(value: string): { infoHash: string; name?: string } | null {
  const magnet = value.trim().replace(/&amp;/gi, "&");
  if (!/^magnet:\?/i.test(magnet)) return null;
  const query = magnet.slice(magnet.indexOf("?") + 1);
  let infoHash: string | null = null;
  let name: string | undefined;
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).toLowerCase();
    const raw = part.slice(eq + 1);
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw.replace(/\+/g, " "));
    } catch {
      decoded = raw.replace(/\+/g, " ");
    }
    if (key === "xt" || key === "xt.1") {
      const match = /^urn:btih:(.+)$/i.exec(decoded);
      if (match) infoHash = normalizeInfoHash(match[1]);
    } else if ((key === "dn" || key === "dn.1") && decoded.trim() && !name) {
      name = decoded.trim().slice(0, 240);
    }
  }
  if (!infoHash) return null;
  return { infoHash, ...(name ? { name } : {}) };
}

/** Build the magnet URI WebTorrent opens for an info hash. */
export function buildMagnetUri(infoHash: string, name?: string): string {
  const hash = infoHash.toLowerCase();
  const params = [`xt=urn:btih:${hash}`];
  if (name?.trim()) params.push(`dn=${encodeURIComponent(name.trim().slice(0, 200))}`);
  for (const tracker of PUBLIC_TRACKERS) params.push(`tr=${encodeURIComponent(tracker)}`);
  return `magnet:?${params.join("&")}`;
}
