import { defineHandler } from "void";
import { listScoreRanking, searchScoreRanking } from "../../src/server/schools";

export const GET = defineHandler(async (c) => {
  const metric = c.req.query("metric") ?? "black_score";
  const mode = c.req.query("mode");
  const q = c.req.query("q") ?? undefined;
  const limitRaw = c.req.query("limit");
  const offsetRaw = c.req.query("offset");

  if (mode === "suggest") {
    const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 8;
    const items = await searchScoreRanking({
      metric,
      q: q ?? "",
      limit: Number.isNaN(limit) ? 8 : limit,
    });
    return { metric, items };
  }

  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 50;
  const offset = offsetRaw ? Number.parseInt(offsetRaw, 10) : 0;

  return listScoreRanking({
    metric,
    q,
    limit: Number.isNaN(limit) ? 50 : limit,
    offset: Number.isNaN(offset) ? 0 : offset,
  });
});
