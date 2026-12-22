import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OpenSubtitles } from "../src/subtitles.js";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("OpenSubtitles subtitle lookup", () => {
  it("resolves a title through Cinemeta and returns sanitised Stremio subtitle objects", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.startsWith("https://v3-cinemeta.strem.io/catalog/movie/top/search=The%20Matrix.json")) {
        return jsonResponse({
          metas: [
            { id: "tt0234215", name: "The Matrix Reloaded", releaseInfo: "2003", type: "movie" },
            { id: "tt0133093", name: "The Matrix", releaseInfo: "1999", type: "movie" },
          ],
        });
      }
      if (url.startsWith("https://opensubtitles-v3.strem.io/subtitles/movie/tt0133093/")) {
        return jsonResponse({
          subtitles: [
            {
              id: "10",
              url: "https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/1",
              lang: "eng",
              movieReleaseName: "1080p.BluRay",
              subtitleFileName: "The.Matrix.1999.1080p.BluRay.srt",
            },
            {
              id: "11",
              url: "https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/1",
              lang: "eng",
              movieReleaseName: "Duplicate URL",
            },
            { id: "12", url: "https://evil.example/sub.srt", lang: "swe" },
            { id: "13", url: "javascript:alert(1)", lang: "swe" },
            { id: "14", url: "https://subs5.strem.io/en/download/file/2", lang: "swe" },
          ],
        });
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;

    const subtitles = new OpenSubtitles({ fetch: fakeFetch, cacheTtlMs: 0 });
    const found = await subtitles.search({
      type: "movie",
      title: "The Matrix",
      year: 1999,
      videoHash: "0123456789abcdef",
      videoSize: 123456,
      filename: "The.Matrix.1999.1080p.BluRay.mkv",
    });
    assert.equal(found.length, 2);
    assert.deepEqual(found[0], {
      id: "os:10",
      url: "https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/1",
      lang: "eng",
      label: "eng · 1080p.BluRay",
    });
    assert.equal(found[1]!.lang, "swe");
    const opensubtitlesCall = calls.find((url) => url.startsWith("https://opensubtitles-v3.strem.io/"))!;
    assert.match(opensubtitlesCall, /\/subtitles\/movie\/tt0133093\/videoHash=0123456789abcdef&videoSize=123456&filename=The\.Matrix\.1999\.1080p\.BluRay\.mkv\.json$/);
  });

  it("uses an explicit IMDb id for episodes and does not need Cinemeta", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url === "https://opensubtitles-v3.strem.io/subtitles/series/tt0944947:2:3.json") {
        return jsonResponse({
          subtitles: [
            { id: "1", url: "https://subs2.strem.io/en/download/one", lang: "eng", movieReleaseName: "Game.of.Thrones.S02E03" },
          ],
        });
      }
      return new Response("missing", { status: 404 });
    }) as typeof fetch;
    const subtitles = new OpenSubtitles({ fetch: fakeFetch, cacheTtlMs: 0 });
    const found = await subtitles.search({
      type: "series",
      title: "Game of Thrones",
      year: 2011,
      season: 2,
      episode: 3,
      imdbId: "tt0944947",
    });
    assert.equal(found.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(found[0]!.label, "eng · Game.of.Thrones.S02E03");
  });

  it("returns no subtitles when no metadata match exists and caches repeated lookups", async () => {
    let calls = 0;
    const fakeFetch = (async (input: RequestInfo | URL) => {
      calls++;
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("v3-cinemeta")) return jsonResponse({ metas: [{ id: "tt0000001", name: "Completely Different", releaseInfo: "1960" }] });
      return jsonResponse({
        subtitles: [{ id: "1", url: "https://subs5.strem.io/en/download/one", lang: "eng" }],
      });
    }) as typeof fetch;
    const subtitles = new OpenSubtitles({ fetch: fakeFetch, cacheTtlMs: 5000 });
    assert.deepEqual(await subtitles.search({ type: "movie", title: "A Film No One Has" }), []);
    assert.equal(calls, 1);

    const first = await subtitles.search({ type: "movie", title: "Something", imdbId: "tt1234567" });
    assert.equal(first.length, 1);
    const second = await subtitles.search({ type: "movie", title: "Something", imdbId: "tt1234567" });
    assert.deepEqual(second, first);
    assert.equal(calls, 2);
  });
});
