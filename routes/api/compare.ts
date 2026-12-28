import { defineHandler } from "void";
import { compareSchoolsByCodes } from "../../src/server/schools";

export const GET = defineHandler(async (c) => {
  const codesRaw = c.req.query("codes") ?? "";
  const codes = codesRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (codes.length === 0) {
    return c.json(
      {
        error: "codes クエリパラメータに学校コードをカンマ区切りで指定してください (最大10件)",
      },
      400,
    );
  }

  return compareSchoolsByCodes(codes);
});
