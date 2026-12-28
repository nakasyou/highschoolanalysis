import { defineHandler } from "void";
import { getSchoolByCode } from "../../../../src/server/schools";

export const GET = defineHandler(async (c) => {
  const code = c.req.param("code") ?? "";
  const school = await getSchoolByCode(code);
  if (!school) {
    return c.json({ error: "School not found" }, 404);
  }

  const metric = c.req.query("metric")?.trim();
  const scores = metric ? school.scores.filter((s) => s.metric === metric) : school.scores;

  return {
    schoolCode: school.schoolCode,
    schoolName: school.name,
    count: scores.length,
    scores,
  };
});
