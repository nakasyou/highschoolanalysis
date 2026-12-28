import { ruleSubmissions } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc } from "void/db";
import { env } from "void/env";
import { findSchoolInParquet } from "../src/server/schoolcode-parquet";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const code = c.req.query("code")?.trim() ?? "";
  const [recentSubmissions, parquetSchool] = await Promise.all([
    db
      .select({
        id: ruleSubmissions.id,
        schoolName: ruleSubmissions.schoolName,
        fileName: ruleSubmissions.fileName,
        fileCategory: ruleSubmissions.fileCategory,
        fileSize: ruleSubmissions.fileSize,
        submittedAt: ruleSubmissions.submittedAt,
      })
      .from(ruleSubmissions)
      .orderBy(desc(ruleSubmissions.id))
      .limit(10),
    code ? findSchoolInParquet(code) : Promise.resolve(null),
  ]);

  return {
    turnstileSiteKey: env.VITE_TURNSTILE_SITE_KEY,
    recentSubmissions,
    initialSchoolName: parquetSchool?.name ?? "",
  };
});

export const head = defineHead(() => ({
  title: "校則資料を投稿",
}));
