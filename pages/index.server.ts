import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import {
  listAttributeDefinitions,
  listPrefectureSummary,
  listSchools,
} from "../src/server/schools";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const q = c.req.query("q") ?? "";
  const prefecture = c.req.query("prefecture") ?? "all";
  const attrKey = c.req.query("attr_key") ?? "all";
  const attrValue = c.req.query("attr_value") ?? "all";

  const [schools, attributes, prefectures] = await Promise.all([
    listSchools({
      q: q || undefined,
      prefecture: prefecture !== "all" ? prefecture : undefined,
      attrKey: attrKey !== "all" ? attrKey : undefined,
      attrValue: attrValue !== "all" ? attrValue : undefined,
    }),
    listAttributeDefinitions(),
    listPrefectureSummary(),
  ]);

  return {
    schools,
    attributes,
    prefectures,
    initialFilter: { q, prefecture, attrKey, attrValue },
  };
});

export const head = defineHead(() => ({
  title: "校則比較 | 高校の校則を項目別に比較",
  titleTemplate: "",
}));
