import { defineHandler } from "void";
import { listPrefectureSummary } from "../../src/server/schools";

export const GET = defineHandler(async () => {
  const prefectures = await listPrefectureSummary();
  return {
    count: prefectures.length,
    prefectures,
  };
});
