import { ruleSourceContents, ruleSources, schools } from "@schema";
import { and, db, eq, sql } from "void/db";
import { storage } from "void/storage";
import { getPrefectureByName, resolvePrefectureName } from "../lib/prefectures";
import { KousokuOrgClient } from "../lib/scrapers/kousoku-org";
import { getMinkouSchoolInfo, getMinkouSchoolReviews } from "../lib/scrapers/minkou";

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * kousoku.org から 1 校の校則を取得し、
 * 学校マスタ + R2 (void/storage) + DB 原文テーブルへ保存する。
 */
export async function ingestFromKousokuOrg(params: {
  url?: string;
  prefecture?: string;
  code?: string;
}) {
  const client = new KousokuOrgClient({ delayMs: 300 });
  const rules = params.url
    ? await client.getSchool(params.url)
    : await client.getSchool(params.prefecture ?? "", params.code);

  if (!rules.code || !rules.prefecture) {
    throw new Error("kousoku.org の学校コードまたは都道府県スラッグを解析できませんでした");
  }

  const prefectureName = resolvePrefectureName(rules.prefecture, rules.prefectureName);
  const existing = await db
    .select()
    .from(schools)
    .where(eq(schools.schoolCode, rules.code))
    .limit(1);

  let schoolId: number;
  if (existing[0]) {
    schoolId = existing[0].id;
    await db
      .update(schools)
      .set({
        name: rules.schoolName || existing[0].name,
        prefecture: rules.prefecture,
        prefectureName,
        kousokuUrl: rules.url,
        updatedAt: sql`(datetime('now'))`,
      })
      .where(eq(schools.id, schoolId));
  } else {
    const [inserted] = await db
      .insert(schools)
      .values({
        schoolCode: rules.code,
        name: rules.schoolName,
        prefecture: rules.prefecture,
        prefectureName,
        kousokuUrl: rules.url,
      })
      .returning({ id: schools.id });
    if (!inserted) {
      throw new Error("学校レコードの作成に失敗しました");
    }
    schoolId = inserted.id;
  }

  const storageKey = `sources/kousoku-org/${rules.prefecture}/${rules.code}.json`;
  const payloadJson = JSON.stringify(rules);
  await storage.put(storageKey, payloadJson, {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });

  const contentHash = await sha256Hex(rules.text);
  const existingSource = await db
    .select()
    .from(ruleSources)
    .where(
      and(
        eq(ruleSources.schoolId, schoolId),
        eq(ruleSources.sourceType, "kousoku_org"),
        eq(ruleSources.externalId, rules.code),
      ),
    )
    .limit(1);

  let sourceId: number;
  if (existingSource[0]) {
    sourceId = existingSource[0].id;
    await db
      .update(ruleSources)
      .set({
        sourceUrl: rules.url,
        title: rules.title,
        publishedAt: rules.publishedAt,
        modifiedAt: rules.modifiedAt,
        storageKey,
        contentHash,
        textLength: rules.text.length,
        fetchedAt: sql`(datetime('now'))`,
      })
      .where(eq(ruleSources.id, sourceId));
  } else {
    const [inserted] = await db
      .insert(ruleSources)
      .values({
        schoolId,
        sourceType: "kousoku_org",
        sourceUrl: rules.url,
        externalId: rules.code,
        title: rules.title,
        publishedAt: rules.publishedAt,
        modifiedAt: rules.modifiedAt,
        storageKey,
        contentHash,
        textLength: rules.text.length,
      })
      .returning({ id: ruleSources.id });
    if (!inserted) {
      throw new Error("ソースレコードの作成に失敗しました");
    }
    sourceId = inserted.id;
  }

  await db
    .insert(ruleSourceContents)
    .values({
      sourceId,
      fullText: rules.text,
      sectionsJson: JSON.stringify(rules.sections),
    })
    .onConflictDoUpdate({
      target: ruleSourceContents.sourceId,
      set: {
        fullText: rules.text,
        sectionsJson: JSON.stringify(rules.sections),
        updatedAt: sql`(datetime('now'))`,
      },
    });

  return {
    schoolCode: rules.code,
    schoolName: rules.schoolName,
    prefecture: rules.prefecture,
    prefectureName,
    sourceId,
    storageKey,
    textLength: rules.text.length,
    sectionsCount: rules.sections.length,
  };
}

/**
 * minkou.jp から学校メタデータと口コミ (校則カテゴリ含む) を取得し、
 * R2 (void/storage) + DB へ保存する。
 */
export async function ingestFromMinkou(params: {
  minkouId: number;
  schoolCode?: string;
  maxPages?: number;
  sessionCookie?: string;
}) {
  const [info, reviews] = await Promise.all([
    getMinkouSchoolInfo(params.minkouId),
    getMinkouSchoolReviews(params.minkouId, {
      maxPages: params.maxPages ?? 2,
      sessionCookie: params.sessionCookie,
      delayMs: 350,
    }),
  ]);

  const prefObj = getPrefectureByName(info.prefecture);
  const prefectureSlug = prefObj?.slug ?? "unknown";
  const prefectureName = prefObj?.name ?? info.prefecture;
  const resolvedCode = params.schoolCode?.trim().toUpperCase() || `MINKOU-${info.id}`;

  const existing = await db
    .select()
    .from(schools)
    .where(params.schoolCode ? eq(schools.schoolCode, resolvedCode) : eq(schools.minkouId, info.id))
    .limit(1);

  let schoolId: number;
  let schoolCode: string;
  if (existing[0]) {
    schoolId = existing[0].id;
    schoolCode = existing[0].schoolCode;
    await db
      .update(schools)
      .set({
        kana: info.kana || existing[0].kana,
        municipality: info.municipality || existing[0].municipality,
        ownerType: info.ownerType,
        genderType: info.genderType,
        minkouId: info.id,
        minkouUrl: info.url,
        updatedAt: sql`(datetime('now'))`,
      })
      .where(eq(schools.id, schoolId));
  } else {
    const [inserted] = await db
      .insert(schools)
      .values({
        schoolCode: resolvedCode,
        name: info.name || `minkou-${info.id}`,
        kana: info.kana || null,
        prefecture: prefectureSlug,
        prefectureName,
        municipality: info.municipality || null,
        ownerType: info.ownerType,
        genderType: info.genderType,
        minkouId: info.id,
        minkouUrl: info.url,
      })
      .returning({ id: schools.id, schoolCode: schools.schoolCode });
    if (!inserted) {
      throw new Error("minkou 学校レコードの作成に失敗しました");
    }
    schoolId = inserted.id;
    schoolCode = inserted.schoolCode;
  }

  const rulesReviews = reviews.filter((r) => Boolean(r.texts["校則"]));
  const combinedText = reviews
    .map((r) => {
      const rulesPart = r.texts["校則"] ? `【校則】\n${r.texts["校則"]}` : "";
      const overallPart = r.texts["総合評価"] ? `【総合評価】\n${r.texts["総合評価"]}` : "";
      return [`# ${r.title} (${r.postedAt ?? "日付不明"})`, rulesPart, overallPart]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n---\n\n");

  const storageKey = `sources/minkou/${info.id}/reviews.json`;
  const payload = {
    info,
    reviews,
    fetchedAt: new Date().toISOString(),
  };
  await storage.put(storageKey, JSON.stringify(payload), {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });

  const externalId = `minkou-${info.id}`;
  const reviewUrl = `https://www.minkou.jp/hischool/school/review/${info.id}/`;
  const contentHash = await sha256Hex(combinedText);
  const metaJson = JSON.stringify({
    minkouId: info.id,
    deviation: info.deviation,
    reviewScores: info.reviewScores,
    totalReviews: reviews.length,
    rulesCategoryReviews: rulesReviews.length,
    truncatedCount: reviews.filter((r) => r.truncated).length,
  });

  const existingSource = await db
    .select()
    .from(ruleSources)
    .where(
      and(
        eq(ruleSources.schoolId, schoolId),
        eq(ruleSources.sourceType, "minkou_review"),
        eq(ruleSources.externalId, externalId),
      ),
    )
    .limit(1);

  let sourceId: number;
  if (existingSource[0]) {
    sourceId = existingSource[0].id;
    await db
      .update(ruleSources)
      .set({
        sourceUrl: reviewUrl,
        title: `${info.name} みんなの高校情報 口コミ`,
        storageKey,
        contentHash,
        textLength: combinedText.length,
        metaJson,
        fetchedAt: sql`(datetime('now'))`,
      })
      .where(eq(ruleSources.id, sourceId));
  } else {
    const [inserted] = await db
      .insert(ruleSources)
      .values({
        schoolId,
        sourceType: "minkou_review",
        sourceUrl: reviewUrl,
        externalId,
        title: `${info.name} みんなの高校情報 口コミ`,
        storageKey,
        contentHash,
        textLength: combinedText.length,
        metaJson,
      })
      .returning({ id: ruleSources.id });
    if (!inserted) {
      throw new Error("minkou ソースレコードの作成に失敗しました");
    }
    sourceId = inserted.id;
  }

  await db
    .insert(ruleSourceContents)
    .values({
      sourceId,
      fullText: combinedText,
      sectionsJson: JSON.stringify(reviews),
    })
    .onConflictDoUpdate({
      target: ruleSourceContents.sourceId,
      set: {
        fullText: combinedText,
        sectionsJson: JSON.stringify(reviews),
        updatedAt: sql`(datetime('now'))`,
      },
    });

  return {
    schoolCode,
    schoolName: info.name,
    minkouId: info.id,
    sourceId,
    storageKey,
    reviewCount: reviews.length,
    rulesReviewCount: rulesReviews.length,
  };
}
