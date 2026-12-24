import { it } from "node:test";
import assert from "node:assert/strict";
import { combinedCatalog, cinemaCatalog, cinemaMeta } from "../src/cinemeta.js";

const archive = async (offset: number) => ({
  metas: [offset, offset + 1].map(n => ({
    name: String(n), id: "ia:" + n, type: "movie" as const, posterShape: "poster" as const, poster: "",
  })),
});

it("continues across the Cinemeta and Archive page boundary", async () => {
  const fetchTitles = async () => Response.json({ metas: [{ type: "movie", name: "Film", id: "tt1234567" }] });
  const ids = [];
  for (const skip of [0, 2, 4]) {
    const page = await combinedCatalog(fetchTitles, "movie", "", skip, 2, archive);
    ids.push(...page.metas.map(m => m.id));
  }
  assert.deepEqual(ids, ["tt1234567", "ia:0", "ia:1", "ia:2", "ia:3", "ia:4"]);
});

it("keeps Archive available when Cinemeta is down", async () => {
  const page = await combinedCatalog(async () => new Response(null, { status: 503 }), "movie", "", 0, 2, archive);
  assert.deepEqual(page.metas, (await archive(0)).metas);
});

it("maps Cinemeta names and episode numbers into Kinora videos", async () => {
  const result = await cinemaMeta(async () => Response.json({ meta: {
    id: "tt1234567", type: "series", name: "Test", videos: [
      { name: "Pilot", season: 1, number: 1 }, { id: "tt1234567:1:2" }, {},
    ],
  } }), "series", "tt1234567");
  assert.deepEqual(result.meta.videos?.map(v => [v.id, v.title]), [
    ["tt1234567:1:1", "Pilot"], ["tt1234567:1:2", "S1E2"],
  ]);
});

it("combines newest and genre results without duplicates or unrelated titles", async () => {
  const title = { name: "Film", id: "tt1234567", type: "movie", genres: ["Sci-Fi"], released: "2020-01-01" };
  const page = await cinemaCatalog(async url => Response.json({ metas: String(url).includes("year.json")
    ? [title, { ...title, id: "tt1234568", genres: ["Drama"] }]
    : [title, { ...title, id: "tt1234569", released: "2021-01-01" }]
  }), "movie", "", 0, 24, "Sci-Fi", true);
  assert.deepEqual(page.metas.map(m => m.id), ["tt1234569", "tt1234567"]);
});
