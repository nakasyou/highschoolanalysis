import { defineHandler } from "void";
import { searchSchoolsInParquet } from "../../../src/server/schoolcode-parquet";

export const GET = defineHandler(async (c) => {
  const q = c.req.query("q") ?? "";
  const limitRaw = c.req.query("limit");
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 8;
  const includeClosed = c.req.query("include_closed") === "true";

  const schools = await searchSchoolsInParquet(q, {
    limit: Number.isNaN(limit) ? 8 : limit,
    includeClosed,
  });

  return {
    count: schools.length,
    schools,
  };
});
