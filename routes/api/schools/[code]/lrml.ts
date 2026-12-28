import { defineHandler } from "void";

export const GET = defineHandler(async (c) => {
  const code = c.req.param("code") ?? "";
  return c.json({
    available: false,
    schoolCode: code,
    versions: [],
    activeDate: null,
    xml: null,
  });
});
