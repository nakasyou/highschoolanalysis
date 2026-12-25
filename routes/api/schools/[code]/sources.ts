import { defineHandler } from "void";
import { getSchoolSourcesWithText } from "../../../../src/server/schools";

/**
 * 取得済み校則ソースの全文・構造化セクションを返す API。
 * UI 側では全文を表示せず、データ解析・構造化パイプライン等から利用する。
 */
export const GET = defineHandler(async (c) => {
  const code = c.req.param("code") ?? "";
  const data = await getSchoolSourcesWithText(code);
  if (!data) {
    return c.json({ error: "School not found" }, 404);
  }
  return data;
});
