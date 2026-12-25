import { defineHandler } from "void";
import { listSchools } from "../../../src/server/schools";

export const GET = defineHandler(async (c) => {
  const q = c.req.query("q") ?? undefined;
  const prefecture = c.req.query("prefecture") ?? undefined;
  const attrKey = c.req.query("attr_key") ?? undefined;
  const attrValue = c.req.query("attr_value") ?? undefined;
  const codesRaw = c.req.query("codes");
  const codes = codesRaw
    ? codesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  // 将来拡張: metric + min_score / max_score でスコア範囲絞り込み可能
  const metric = c.req.query("metric") ?? undefined;
  const minScoreRaw = c.req.query("min_score");
  const maxScoreRaw = c.req.query("max_score");
  const minScore = minScoreRaw !== undefined ? Number.parseFloat(minScoreRaw) : undefined;
  const maxScore = maxScoreRaw !== undefined ? Number.parseFloat(maxScoreRaw) : undefined;

  const limitRaw = c.req.query("limit");
  const offsetRaw = c.req.query("offset");
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 100;
  const offset = offsetRaw ? Number.parseInt(offsetRaw, 10) : 0;

  const items = await listSchools({
    q,
    prefecture,
    attrKey,
    attrValue,
    codes,
    metric,
    minScore,
    maxScore,
    limit: Number.isNaN(limit) ? 100 : limit,
    offset: Number.isNaN(offset) ? 0 : offset,
  });

  return {
    count: items.length,
    schools: items,
  };
});
