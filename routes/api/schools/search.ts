import { defineHandler } from "void";
import { searchSchoolsInParquet } from "../../../src/server/schoolcode-parquet";
import { getAnalyzedSchoolCodes } from "../../../src/server/schools";

export const GET = defineHandler(async (c) => {
  const q = c.req.query("q") ?? "";
  const limitRaw = c.req.query("limit");
  const limit = limitRaw ? Number.parseInt(limitRaw, 10) : 8;
  const includeClosed = c.req.query("include_closed") === "true";
  const analyzedOnly = c.req.query("analyzed_only") === "true";
  const allowedCodes = analyzedOnly ? await getAnalyzedSchoolCodes() : undefined;

  const schools = await searchSchoolsInParquet(q, {
    limit: Number.isNaN(limit) ? 8 : limit,
    includeClosed,
    allowedCodes,
  });

  return {
    count: schools.length,
    schools,
  };
});
