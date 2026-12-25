import { ruleSubmissions } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc } from "void/db";
import { env } from "void/env";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const recentSubmissions = await db
    .select({
      id: ruleSubmissions.id,
      schoolName: ruleSubmissions.schoolName,
      prefectureName: ruleSubmissions.prefectureName,
      fileName: ruleSubmissions.fileName,
      fileCategory: ruleSubmissions.fileCategory,
      fileSize: ruleSubmissions.fileSize,
      submittedAt: ruleSubmissions.submittedAt,
    })
    .from(ruleSubmissions)
    .orderBy(desc(ruleSubmissions.id))
    .limit(10);

  return {
    turnstileSiteKey: env.VITE_TURNSTILE_SITE_KEY,
    recentSubmissions,
  };
});

export const head = defineHead(() => ({
  title: "校則資料を投稿",
}));
