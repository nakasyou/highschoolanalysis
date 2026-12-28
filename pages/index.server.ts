import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import {
  listAttributeDefinitions,
  listPrefectureScoreAverages,
  listPrefectureSummary,
  listSchools,
  listScoreRanking,
} from "../src/server/schools";

export type Props = InferProps<typeof loader>;

const SCORE_METRICS = ["black_score", "gender_gap_score", "privacy_intervention_score"] as const;

export const loader = defineHandler(async (c) => {
  const q = c.req.query("q") ?? "";
  const prefecture = c.req.query("prefecture") ?? "all";
  const attrKey = c.req.query("attr_key") ?? "all";
  const attrValue = c.req.query("attr_value") ?? "all";

  const [schools, attributes, prefectures, prefectureScoreLists, rankings] = await Promise.all([
    listSchools({
      q: q || undefined,
      prefecture: prefecture !== "all" ? prefecture : undefined,
      attrKey: attrKey !== "all" ? attrKey : undefined,
      attrValue: attrValue !== "all" ? attrValue : undefined,
    }),
    listAttributeDefinitions(),
    listPrefectureSummary(),
    Promise.all(
      SCORE_METRICS.map(
        async (metric) => [metric, await listPrefectureScoreAverages(metric)] as const,
      ),
    ),
    Promise.all(SCORE_METRICS.map((metric) => listScoreRanking({ metric, limit: 50, offset: 0 }))),
  ]);

  const prefectureScoresByMetric = Object.fromEntries(prefectureScoreLists);
  const initialRankings = Object.fromEntries(rankings.map((r) => [r.metric, r]));

  return {
    schools,
    attributes,
    prefectures,
    prefectureScoresByMetric,
    initialRankings,
    initialFilter: { q, prefecture, attrKey, attrValue },
  };
});

export const head = defineHead(() => ({
  title: "校則比較 | 高校の校則を項目別に比較",
  titleTemplate: "",
}));
