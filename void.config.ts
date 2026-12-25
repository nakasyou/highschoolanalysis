import { defineConfig } from "void/config";

export default defineConfig({
  routing: {
    typedRoutes: true,
  },
  head: {
    title: "校則比較 | highschoolanalysis",
    titleTemplate: "%s | 校則比較",
    htmlAttrs: { lang: "ja" },
    meta: [
      { charset: "utf8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      {
        name: "description",
        content: "全国の高校の校則を項目別に構造化して比較できるデータベース",
      },
    ],
  },
  worker: {
    compatibility_date: "2026-03-24",
    compatibility_flags: ["nodejs_compat"],
  },
});
