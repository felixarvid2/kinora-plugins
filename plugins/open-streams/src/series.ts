// Episode lists for series: one Archive item holds the whole season as
// separate video files (often the same episode in two or three formats). We
// collapse those variants into one episode, parse season/episode numbers from
// the file names, and map each episode back to its torrent file index.

import { type ArchiveFile, filenameOf, isVideoFile } from "./archive.js";
import { cleanText, fileScore, qualityLabel, type TorrentFileInfo } from "./protocol.js";

export interface SeriesEpisode {
  season: number;
  episode: number;
  title: string;
  fileIndex: number;
  filename: string;
  path: string;
  size: number;
  quality: string;
}

export interface EpisodeNumber {
  season: number;
  episode: number;
}

const MAX_EPISODES = 120;

function stripExtension(name: string): string {
  const base = filenameOf(name);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/** Season and episode from patterns like S01E02, 1x02, Ep 2 or a leading 02. */
export function parseEpisodeNumber(text: string): EpisodeNumber | null {
  const sxe = text.match(/\bs(?:eason)?[ ._-]*(\d{1,2})[ ._-]*e(?:p(?:isode)?)?[ ._-]*(\d{1,3})\b/i);
  if (sxe) return valid(Number(sxe[1]), Number(sxe[2]));
  const season = text.match(/\bseason[ ._-]*(\d{1,2})\b[^0-9]{0,12}\b(?:episode|ep|e)[ ._-]*(\d{1,3})\b/i);
  if (season) return valid(Number(season[1]), Number(season[2]));
  const nx = text.match(/(?:^|[^0-9])(\d{1,2})x(\d{1,3})(?:[^0-9]|$)/i);
  if (nx) return valid(Number(nx[1]), Number(nx[2]));
  const ep = text.match(/\b(?:episode|ep)[ ._-]*(\d{1,3})\b/i);
  if (ep) return valid(1, Number(ep[1]));
  // "data/season 1/01.mp4": a season followed by a bare episode number.
  const seasonOnly = text.match(/\bseason[ ._-]*(\d{1,2})\b/i);
  if (seasonOnly) {
    const rest = text.slice((seasonOnly.index ?? 0) + seasonOnly[0].length);
    const number = rest.match(/(?:^|[^0-9])(\d{1,3})(?=[^0-9]|$)/);
    if (number) return valid(Number(seasonOnly[1]), Number(number[1]));
  }
  // "Show 01 ..." / "Sherlock Holmes 01 ...".
  const named = text.match(/\b(?:show|series|holmes)[ ._-]+(\d{1,3})\b/i);
  if (named) return valid(1, Number(named[1]));
  // A bare "01" at the start, as in "season 1/01.mp4".
  const leading = text.match(/^\s*(\d{1,3})(?=[\s._-]|$)/);
  if (leading) return valid(1, Number(leading[1]));
  return null;
}

function valid(season: number, episode: number): EpisodeNumber | null {
  if (!Number.isInteger(season) || !Number.isInteger(episode)) return null;
  if (season < 0 || season > 99 || episode < 1 || episode > 999) return null;
  return { season, episode };
}

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);

function titleCase(text: string): string {
  const words = text.toLowerCase().split(" ");
  return words
    .map((word, index) => {
      if (index > 0 && SMALL_WORDS.has(word)) return word;
      return word ? word[0]!.toUpperCase() + word.slice(1) : word;
    })
    .join(" ");
}

/** A readable episode title: no file extension, numbering or series prefix. */
export function episodeTitle(path: string, number: EpisodeNumber, seriesNames: string[] = []): string {
  let title = stripExtension(path)
    .replace(/_+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  // Drop S01E02 anywhere in the name, plus the separators around it.
  title = title.replace(/[\s._-]*\bs(?:eason)?[ ._-]*\d{1,2}[ ._-]*e(?:p(?:isode)?)?[ ._-]*\d{1,3}\b[\s._-]*/gi, " ");
  title = title.replace(/[\s._-]*\b(?:episode|ep)[ ._-]*\d{1,3}\b[\s._-]*/gi, " ");
  title = title.replace(/\s+/g, " ").trim();
  // Drop a leading "Season 1" / "#12" marker.
  title = title.replace(/^(?:season\s*\d{1,2}|#\d{1,3})[\s._:-]*/i, "").trim();

  // Drop the series name when it starts the title, including the last two
  // words of a longer name ("The Adventures of Sherlock Holmes" -> "Sherlock Holmes").
  const names = [...seriesNames].sort((a, b) => b.length - a.length);
  for (const name of names) {
    const lower = title.toLowerCase();
    const candidate = name.toLowerCase().replace(/^the\s+/, "");
    if (candidate && lower.startsWith(candidate)) {
      title = title.slice(candidate.length).replace(/^[\s._:-]+/, "").trim();
      break;
    }
    const tail = name.split(/\s+/).slice(-2).join(" ").toLowerCase();
    if (tail.includes(" ") && lower.startsWith(tail)) {
      title = title.slice(tail.length).replace(/^[\s._:-]+/, "").trim();
      break;
    }
  }
  // Drop a leading episode number left over after the name ("01 The Case...").
  const hadLeadingNumber = /^(?:19|20)\d{2}\b/.test(title) ? false : /^\d{1,3}(?:[\s._:-]+|$)/.test(title);
  if (hadLeadingNumber) title = title.replace(/^\d{1,3}[\s._:-]*/, "").trim();
  if (!title) return `Episode ${number.episode}`;
  const hasLower = /[a-z]/.test(title);
  if (!hasLower) title = titleCase(title);
  return cleanText(title, 140) || `Episode ${number.episode}`;
}

interface Candidate {
  file: TorrentFileInfo;
  base: string;
  number: EpisodeNumber;
  archive?: ArchiveFile;
  score: number;
}

/**
 * Collapse format variants of the same episode and choose the best one.
 * `seriesNames` are the names to strip from episode titles.
 */
export function buildEpisodes(files: TorrentFileInfo[], archiveFiles: ArchiveFile[], seriesNames: string[] = []): SeriesEpisode[] {
  // Match each torrent file to the Archive file with the same file name, so
  // an .mp4 is scored as an .mp4 and an .mkv as an .mkv (the torrent paths
  // carry the torrent's root folder, the Archive names do not).
  const archiveByName = new Map(archiveFiles.map((f) => [filenameOf(f.name).toLowerCase(), f]));
  const best = new Map<string, Candidate>();

  for (const file of files) {
    if (file.length < 50_000 || !isVideoFile(file.path)) continue;
    const lowerPath = file.path.toLowerCase().replace(/\\/g, "/");
    if (lowerPath.includes("/sample/") || /(^|\/)sample[ ._-]/.test(lowerPath)) continue;
    const base = stripExtension(file.path);
    const keyText = base.replace(/[._-]+/g, " ");
    const number = parseEpisodeNumber(keyText) ?? parseEpisodeNumber(file.path.replace(/[._-]+/g, " "));
    if (!number) continue;
    const archive = archiveByName.get(filenameOf(file.path).toLowerCase());
    const score = fileScore(archive, filenameOf(file.path), file.length);
    const key = `${number.season}:${number.episode}`;
    const existing = best.get(key);
    if (!existing || score > existing.score) {
      best.set(key, { file, base, number, archive, score });
    }
  }

  return [...best.values()]
    .sort((a, b) => a.number.season - b.number.season || a.number.episode - b.number.episode || a.base.localeCompare(b.base))
    .slice(0, MAX_EPISODES)
    .map((c) => ({
      season: c.number.season,
      episode: c.number.episode,
      title: episodeTitle(c.file.path, c.number, seriesNames),
      fileIndex: c.file.index,
      filename: filenameOf(c.file.path),
      path: c.file.path,
      size: c.file.length,
      quality: qualityLabel(c.archive, filenameOf(c.file.path)),
    }));
}

/** Video entries as Stremio series metadata expects them. */
export function videoEntries(identifier: string, episodes: SeriesEpisode[]) {
  return episodes.map((ep) => ({
    id: `ia:${identifier}:${ep.season}:${ep.episode}`,
    title: ep.title,
    season: ep.season,
    episode: ep.episode,
    overview: `${formatEpisode(ep)} · ${ep.quality}`,
  }));
}

export function formatEpisode(ep: Pick<SeriesEpisode, "season" | "episode">): string {
  return ep.season > 0 ? `S${String(ep.season).padStart(2, "0")}E${String(ep.episode).padStart(2, "0")}` : `E${String(ep.episode).padStart(2, "0")}`;
}

/** Series request ids look like `ia:pioneer-one:1:2`. */
export function parseSeriesRequestId(itemId: string): { identifier: string; season: number; episode: number } | null {
  const parts = itemId.split(":");
  if (parts.length !== 4 || parts[0] !== "ia") return null;
  const identifier = parts[1]!;
  const season = Number(parts[2]);
  const episode = Number(parts[3]);
  if (!Number.isInteger(season) || !Number.isInteger(episode) || season < 0 || episode < 1) return null;
  return { identifier, season, episode };
}
