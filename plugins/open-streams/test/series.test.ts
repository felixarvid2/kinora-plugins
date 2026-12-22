import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildEpisodes, episodeTitle, parseEpisodeNumber, parseSeriesRequestId } from "../src/series.js";

describe("series episode numbers", () => {
  it("reads SxxEyy, Season/Episode, NxNN, Ep N and bare numbers", () => {
    assert.deepEqual(parseEpisodeNumber("Tate s01e07 TIGERO"), { season: 1, episode: 7 });
    assert.deepEqual(parseEpisodeNumber("Bonanza Season 2 Episode 13"), { season: 2, episode: 13 });
    assert.deepEqual(parseEpisodeNumber("Some Show 3x04"), { season: 3, episode: 4 });
    assert.deepEqual(parseEpisodeNumber("Pioneer One Ep. 5"), { season: 1, episode: 5 });
    assert.deepEqual(parseEpisodeNumber("Sherlock Holmes 01 The Case of the Cunningham Heritage"), { season: 1, episode: 1 });
    assert.deepEqual(parseEpisodeNumber("data season 1 02"), { season: 1, episode: 2 });
  });

  it("ignores years and titles without an episode marker", () => {
    assert.equal(parseEpisodeNumber("Film 1954"), null);
    assert.equal(parseEpisodeNumber("Big Buck Bunny 60fps 4K"), null);
    assert.equal(parseEpisodeNumber("Show 2024 1080p"), null);
  });
});

describe("series episode titles", () => {
  it("strips numbering, formats and the series name", () => {
    assert.equal(episodeTitle("Tate-s01e01-HOME TOWN.mp4", { season: 1, episode: 1 }, ["Tate"]), "Home Town");
    assert.equal(episodeTitle("season 1/Pioneer One S01E02.mp4", { season: 1, episode: 2 }, ["Pioneer One"]), "Episode 2");
    assert.equal(
      episodeTitle("Sherlock Holmes 01 The Case of the Cunningham Heritage.mp4", { season: 1, episode: 1 }, ["The Adventures of Sherlock Holmes"]),
      "The Case of the Cunningham Heritage",
    );
    assert.equal(episodeTitle("s01e01_EntertheLoneRanger.mp4", { season: 1, episode: 1 }, ["The Lone Ranger"]), "Enterthe Lone Ranger");
    assert.equal(episodeTitle("Show - The Long Goodbye.mp4", { season: 1, episode: 4 }, ["Show"]), "The Long Goodbye");
  });
});

describe("building a series", () => {
  const archiveFiles = [
    { name: "Tate-s01e01-HOME TOWN.mp4", format: "MPEG4", size: "84000000", height: "360" },
    { name: "Tate-s01e01-HOME TOWN.ogv", format: "Ogg Video", size: "113000000", height: "300" },
    { name: "Tate-s01e02-STOPOVER.mp4", format: "MPEG4", size: "80000000", height: "360" },
    { name: "Tate-s01e02-STOPOVER.ogv", format: "Ogg Video", size: "111000000", height: "300" },
    { name: "Tate_archive.torrent", format: "Archive BitTorrent", size: "3000" },
  ];
  const torrentFiles = [
    { index: 0, path: "Tate-s01e01-HOME TOWN.ogv", length: 113000000 },
    { index: 1, path: "Tate-s01e01-HOME TOWN.mp4", length: 84000000 },
    { index: 2, path: "Tate-s01e02-STOPOVER.mp4", length: 80000000 },
    { index: 3, path: "Tate-s01e02-STOPOVER.ogv", length: 111000000 },
    { index: 4, path: "Tate_archive.torrent", length: 3000 },
  ];

  it("collapses format variants and keeps the better file for each episode", () => {
    const episodes = buildEpisodes(torrentFiles, archiveFiles, ["Tate"]);
    assert.equal(episodes.length, 2);
    assert.deepEqual(
      episodes.map((e) => ({ season: e.season, episode: e.episode, title: e.title, filename: e.filename, quality: e.quality, index: e.fileIndex })),
      [
        { season: 1, episode: 1, title: "Home Town", filename: "Tate-s01e01-HOME TOWN.mp4", quality: "360p", index: 1 },
        { season: 1, episode: 2, title: "Stopover", filename: "Tate-s01e02-STOPOVER.mp4", quality: "360p", index: 2 },
      ],
    );
  });

  it("parses series request ids and rejects malformed ones", () => {
    assert.deepEqual(parseSeriesRequestId("ia:pioneer-one:1:2"), { identifier: "pioneer-one", season: 1, episode: 2 });
    assert.equal(parseSeriesRequestId("ia:pioneer-one"), null);
    assert.equal(parseSeriesRequestId("ia:pioneer-one:1"), null);
    assert.equal(parseSeriesRequestId("tt123:1:1"), null);
    assert.equal(parseSeriesRequestId("ia:pioneer-one:x:2"), null);
    assert.equal(parseSeriesRequestId("ia:pioneer-one:1:0"), null);
  });
});
