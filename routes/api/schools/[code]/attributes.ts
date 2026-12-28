import { defineHandler } from "void";
import { getSchoolByCode, listAttributeDefinitions } from "../../../../src/server/schools";

export const GET = defineHandler(async (c) => {
  const code = c.req.param("code") ?? "";
  const school = await getSchoolByCode(code);
  if (!school) {
    return c.json({ error: "School not found" }, 404);
  }

  const category = c.req.query("category")?.trim();
  const key = c.req.query("key")?.trim();

  let entries = Object.values(school.attributes);
  if (key) {
    entries = entries.filter((item) => item.key === key);
  } else if (category) {
    const defs = await listAttributeDefinitions();
    const keysInCategory = new Set(defs.filter((d) => d.category === category).map((d) => d.key));
    entries = entries.filter((item) => keysInCategory.has(item.key));
  }

  return {
    schoolCode: school.schoolCode,
    schoolName: school.name,
    count: entries.length,
    attributes: entries,
  };
});
