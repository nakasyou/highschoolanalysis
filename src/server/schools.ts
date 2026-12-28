import {
  attributeDefinitions,
  ruleSourceContents,
  ruleSources,
  schoolAttributes,
  schoolClusters,
  schoolScores,
  schools,
} from "@schema";
import { and, asc, db, desc, eq, gte, inArray, like, lte, or, sql } from "void/db";
import { storage } from "void/storage";
import { findSchoolInParquet } from "./schoolcode-parquet";

export interface AttributeDefinitionRow {
  key: string;
  label: string;
  category: string;
  categoryLabel: string;
  valueType: string;
  enumValues: Array<string>;
  description: string | null;
  displayOrder: number;
  isComparable: boolean;
}

export interface StructuredAttributeItem {
  key: string;
  normalizedValue: string;
  displayValue: string;
  detailSummary: string | null;
  genderScope: string;
  confidence: string;
  sourceId: number | null;
  sourceUrl: string | null;
  sourceType: string | null;
  updatedAt: string;
}

export interface CitationSource {
  id: number;
  sourceType: string;
  sourceUrl: string | null;
  title: string | null;
  publishedAt: string | null;
  modifiedAt: string | null;
  fetchedAt: string;
  textLength: number | null;
}

export interface SchoolScoreItem {
  metric: string;
  version: string;
  value: number;
  details: unknown;
  computedAt: string;
}

export interface SchoolClusterItem {
  modelVersion: string;
  clusterId: string;
  clusterName: string | null;
  labels: Array<string>;
  confidence: number | null;
  assignedAt: string;
}

export interface SchoolWithAttributes {
  id: number;
  schoolCode: string;
  name: string;
  kana: string | null;
  prefecture: string;
  prefectureName: string;
  municipality: string | null;
  address?: string | null;
  ownerType: string;
  genderType: string;
  minkouId: number | null;
  kousokuUrl: string | null;
  minkouUrl: string | null;
  attributes: Record<string, StructuredAttributeItem>;
  citations: Array<CitationSource>;
  scores: Array<SchoolScoreItem>;
  clusters: Array<SchoolClusterItem>;
}

export interface SchoolListFilter {
  q?: string;
  prefecture?: string;
  attrKey?: string;
  attrValue?: string;
  codes?: Array<string>;
  metric?: string;
  minScore?: number;
  maxScore?: number;
  limit?: number;
  offset?: number;
}

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | Array<JsonValue>
  | { [key: string]: JsonValue };

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (typeof value === "object") {
    return Object.values(value).every(isJsonValue);
  }
  return false;
}

function parseJsonValue(raw: string | null | undefined): JsonValue {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isJsonValue(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseStringArray(raw: string | null | undefined): Array<string> {
  const value = parseJsonValue(raw);
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

export async function listAttributeDefinitions(): Promise<Array<AttributeDefinitionRow>> {
  const rows = await db
    .select()
    .from(attributeDefinitions)
    .orderBy(asc(attributeDefinitions.displayOrder), asc(attributeDefinitions.key));

  const hasSplitSocksShoes = rows.some((r) => r.key === "socks" || r.key === "shoes");
  const mapped: Array<AttributeDefinitionRow> = [];
  for (const row of rows) {
    if (row.key === "socks_shoes" && !hasSplitSocksShoes) {
      mapped.push(
        {
          key: "socks",
          label: "靴下の指定",
          category: row.category,
          categoryLabel: row.categoryLabel,
          valueType: row.valueType,
          enumValues: ["allowed", "restricted", "unspecified"],
          description: "靴下の色や丈・形状の指定の有無",
          displayOrder: row.displayOrder,
          isComparable: row.isComparable === 1,
        },
        {
          key: "shoes",
          label: "靴の指定",
          category: row.category,
          categoryLabel: row.categoryLabel,
          valueType: row.valueType,
          enumValues: ["allowed", "restricted", "required", "unspecified"],
          description: "通学靴の指定や色・種類の制限の有無",
          displayOrder: row.displayOrder + 5,
          isComparable: row.isComparable === 1,
        },
      );
      continue;
    }
    mapped.push({
      key: row.key,
      label: row.key === "uniform_policy" ? "制服" : row.label,
      category: row.category,
      categoryLabel: row.categoryLabel,
      valueType: row.valueType,
      enumValues: parseStringArray(row.enumValuesJson),
      description: row.description,
      displayOrder: row.displayOrder,
      isComparable: row.isComparable === 1,
    });
  }
  return mapped;
}

export async function listPrefectureSummary(): Promise<
  Array<{ slug: string; name: string; count: number }>
> {
  const rows = await db
    .select({
      slug: schools.prefecture,
      name: schools.prefectureName,
    })
    .from(schools)
    .orderBy(asc(schools.prefecture));

  const map = new Map<string, { slug: string; name: string; count: number }>();
  for (const r of rows) {
    const existing = map.get(r.slug);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(r.slug, { slug: r.slug, name: r.name, count: 1 });
    }
  }
  return [...map.values()];
}

function chunkArray<T>(items: Array<T>, size: number): Array<Array<T>> {
  const chunks: Array<Array<T>> = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function hydrateSchools(
  schoolRows: Array<typeof schools.$inferSelect>,
): Promise<Array<SchoolWithAttributes>> {
  if (schoolRows.length === 0) {
    return [];
  }
  const idChunks = chunkArray(
    schoolRows.map((s) => s.id),
    80,
  );

  const [attrChunks, sourceChunks, scoreChunks, clusterChunks] = await Promise.all([
    Promise.all(
      idChunks.map((ids) =>
        db.select().from(schoolAttributes).where(inArray(schoolAttributes.schoolId, ids)),
      ),
    ),
    Promise.all(
      idChunks.map((ids) =>
        db
          .select({
            id: ruleSources.id,
            schoolId: ruleSources.schoolId,
            sourceType: ruleSources.sourceType,
            sourceUrl: ruleSources.sourceUrl,
            title: ruleSources.title,
            publishedAt: ruleSources.publishedAt,
            modifiedAt: ruleSources.modifiedAt,
            fetchedAt: ruleSources.fetchedAt,
            textLength: ruleSources.textLength,
          })
          .from(ruleSources)
          .where(inArray(ruleSources.schoolId, ids))
          .orderBy(desc(ruleSources.fetchedAt)),
      ),
    ),
    Promise.all(
      idChunks.map((ids) =>
        db.select().from(schoolScores).where(inArray(schoolScores.schoolId, ids)),
      ),
    ),
    Promise.all(
      idChunks.map((ids) =>
        db.select().from(schoolClusters).where(inArray(schoolClusters.schoolId, ids)),
      ),
    ),
  ]);

  const attrRows = attrChunks.flat();
  const sourceRows = sourceChunks.flat();
  const scoreRows = scoreChunks.flat();
  const clusterRows = clusterChunks.flat();

  const sourceById = new Map(sourceRows.map((src) => [src.id, src]));
  const sourcesBySchool = new Map<number, Array<CitationSource>>();
  for (const src of sourceRows) {
    const list = sourcesBySchool.get(src.schoolId) ?? [];
    list.push({
      id: src.id,
      sourceType: src.sourceType,
      sourceUrl: src.sourceUrl,
      title: src.title,
      publishedAt: src.publishedAt,
      modifiedAt: src.modifiedAt,
      fetchedAt: src.fetchedAt,
      textLength: src.textLength,
    });
    sourcesBySchool.set(src.schoolId, list);
  }

  const attrsBySchool = new Map<number, Record<string, StructuredAttributeItem>>();
  for (const attr of attrRows) {
    const record = attrsBySchool.get(attr.schoolId) ?? {};
    const linkedSource = attr.sourceId ? sourceById.get(attr.sourceId) : undefined;
    record[attr.attributeKey] = {
      key: attr.attributeKey,
      normalizedValue: attr.normalizedValue,
      displayValue: attr.displayValue,
      detailSummary: attr.detailSummary,
      genderScope: attr.genderScope,
      confidence: attr.confidence,
      sourceId: attr.sourceId,
      sourceUrl: linkedSource?.sourceUrl ?? null,
      sourceType: linkedSource?.sourceType ?? null,
      updatedAt: attr.updatedAt,
    };
    attrsBySchool.set(attr.schoolId, record);
  }

  for (const record of attrsBySchool.values()) {
    const legacy = record.socks_shoes;
    if (!legacy || record.socks || record.shoes) {
      continue;
    }
    const parts = [legacy.displayValue, ...(legacy.detailSummary?.split(" / ") ?? [])].filter(
      Boolean,
    );
    const socksParts = parts.filter((p) => p.includes("靴下") && !p.includes("自由"));
    const shoesParts = parts.filter(
      (p) => p.includes("靴") && !p.includes("靴下") && !p.includes("自由"),
    );
    const shoesFree = parts.some(
      (p) => p.includes("通学靴自由") || (p.includes("靴") && p.includes("自由")),
    );
    const socksFree = parts.some((p) => p.includes("靴下") && p.includes("自由"));

    if (socksParts.length > 0) {
      record.socks = {
        ...legacy,
        key: "socks",
        normalizedValue: "restricted",
        displayValue: socksParts[0] ?? "指定あり",
        detailSummary: socksParts.length > 1 ? socksParts.slice(1).join(" / ") : null,
      };
    } else if (socksFree || (legacy.normalizedValue === "allowed" && !shoesFree)) {
      record.socks = {
        ...legacy,
        key: "socks",
        normalizedValue: "allowed",
        displayValue: "指定なし",
        detailSummary: null,
      };
    }

    if (shoesParts.length > 0) {
      record.shoes = {
        ...legacy,
        key: "shoes",
        normalizedValue: shoesParts.some((p) => p.includes("指定通学靴"))
          ? "required"
          : "restricted",
        displayValue: shoesParts[0] ?? "指定あり",
        detailSummary: shoesParts.length > 1 ? shoesParts.slice(1).join(" / ") : null,
      };
    } else if (shoesFree || legacy.normalizedValue === "allowed") {
      record.shoes = {
        ...legacy,
        key: "shoes",
        normalizedValue: "allowed",
        displayValue: "指定なし",
        detailSummary: null,
      };
    }
  }

  for (const record of attrsBySchool.values()) {
    const phone = record.smartphone;
    if (
      phone &&
      phone.normalizedValue === "allowed" &&
      phone.detailSummary &&
      /(禁止|義務|朝預け|保管|制限)/.test(phone.detailSummary)
    ) {
      record.smartphone = {
        ...phone,
        normalizedValue: "restricted",
        displayValue: "校内使用に制限あり",
      };
    }
  }

  const scoresBySchool = new Map<number, Array<SchoolScoreItem>>();
  for (const s of scoreRows) {
    const list = scoresBySchool.get(s.schoolId) ?? [];
    list.push({
      metric: s.metric,
      version: s.version,
      value: s.value,
      details: parseJsonValue(s.detailsJson),
      computedAt: s.computedAt,
    });
    scoresBySchool.set(s.schoolId, list);
  }

  const clustersBySchool = new Map<number, Array<SchoolClusterItem>>();
  for (const cl of clusterRows) {
    const list = clustersBySchool.get(cl.schoolId) ?? [];
    list.push({
      modelVersion: cl.modelVersion,
      clusterId: cl.clusterId,
      clusterName: cl.clusterName,
      labels: parseStringArray(cl.labelsJson),
      confidence: cl.confidence,
      assignedAt: cl.assignedAt,
    });
    clustersBySchool.set(cl.schoolId, list);
  }

  return schoolRows.map((s) => ({
    id: s.id,
    schoolCode: s.schoolCode,
    name: s.name,
    kana: s.kana,
    prefecture: s.prefecture,
    prefectureName: s.prefectureName,
    municipality: s.municipality,
    ownerType: s.ownerType,
    genderType: s.genderType,
    minkouId: s.minkouId,
    kousokuUrl: s.kousokuUrl,
    minkouUrl: s.minkouUrl,
    attributes: attrsBySchool.get(s.id) ?? {},
    citations: sourcesBySchool.get(s.id) ?? [],
    scores: scoresBySchool.get(s.id) ?? [],
    clusters: clustersBySchool.get(s.id) ?? [],
  }));
}

export async function listSchools(
  filter: SchoolListFilter = {},
): Promise<Array<SchoolWithAttributes>> {
  const conditions = [];

  if (filter.prefecture && filter.prefecture !== "all") {
    conditions.push(eq(schools.prefecture, filter.prefecture.toLowerCase()));
  }

  if (filter.codes && filter.codes.length > 0) {
    const upperCodes = filter.codes.map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (upperCodes.length > 0) {
      conditions.push(inArray(schools.schoolCode, upperCodes));
    }
  }

  if (filter.q && filter.q.trim()) {
    const pattern = `%${filter.q.trim()}%`;
    conditions.push(
      or(
        like(schools.name, pattern),
        like(schools.kana, pattern),
        like(schools.schoolCode, pattern),
        like(schools.prefectureName, pattern),
        like(schools.municipality, pattern),
      ),
    );
  }

  // 属性フィルタ: attributeKey (+ 任意で normalizedValue)
  if (filter.attrKey && filter.attrKey !== "all") {
    const attrConds = [eq(schoolAttributes.attributeKey, filter.attrKey)];
    if (filter.attrValue && filter.attrValue !== "all") {
      attrConds.push(eq(schoolAttributes.normalizedValue, filter.attrValue));
    }
    const matchingAttrs = await db
      .select({ schoolId: schoolAttributes.schoolId })
      .from(schoolAttributes)
      .where(and(...attrConds));

    const matchedIds = [...new Set(matchingAttrs.map((r) => r.schoolId))];
    if (matchedIds.length === 0) {
      return [];
    }
    conditions.push(inArray(schools.id, matchedIds));
  }

  // 将来拡張: metric + minScore / maxScore 範囲フィルタ
  if (filter.metric) {
    const scoreConds = [eq(schoolScores.metric, filter.metric)];
    if (typeof filter.minScore === "number" && !Number.isNaN(filter.minScore)) {
      scoreConds.push(gte(schoolScores.value, filter.minScore));
    }
    if (typeof filter.maxScore === "number" && !Number.isNaN(filter.maxScore)) {
      scoreConds.push(lte(schoolScores.value, filter.maxScore));
    }
    const matchingScores = await db
      .select({ schoolId: schoolScores.schoolId })
      .from(schoolScores)
      .where(and(...scoreConds));

    const matchedIds = [...new Set(matchingScores.map((r) => r.schoolId))];
    if (matchedIds.length === 0) {
      return [];
    }
    conditions.push(inArray(schools.id, matchedIds));
  }

  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 200);
  const offset = Math.max(filter.offset ?? 0, 0);

  const query = db
    .select()
    .from(schools)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(schools.prefecture), asc(schools.name))
    .limit(limit)
    .offset(offset);

  const rows = await query;
  const hydrated = await hydrateSchools(rows);

  // codes 指定時はリクエスト順を維持
  if (filter.codes && filter.codes.length > 0) {
    const order = new Map(filter.codes.map((c, idx) => [c.trim().toUpperCase(), idx]));
    hydrated.sort((a, b) => (order.get(a.schoolCode) ?? 999) - (order.get(b.schoolCode) ?? 999));
  }

  return hydrated;
}

export async function getSchoolByCode(code: string): Promise<SchoolWithAttributes | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) {
    return null;
  }

  const [parquetSchool, rows] = await Promise.all([
    findSchoolInParquet(normalized),
    db.select().from(schools).where(eq(schools.schoolCode, normalized)).limit(1),
  ]);

  const [hydrated] = rows.length > 0 ? await hydrateSchools(rows) : [];

  if (parquetSchool) {
    return {
      id: hydrated?.id ?? 0,
      schoolCode: parquetSchool.schoolCode,
      name: parquetSchool.name,
      kana: hydrated?.kana ?? parquetSchool.kana,
      prefecture: parquetSchool.prefecture,
      prefectureName: parquetSchool.prefectureName,
      municipality: hydrated?.municipality ?? parquetSchool.municipality,
      address: parquetSchool.address || null,
      ownerType: parquetSchool.ownerType,
      genderType:
        hydrated?.genderType && hydrated.genderType !== "unknown"
          ? hydrated.genderType
          : (parquetSchool.genderType ?? "unknown"),
      minkouId: hydrated?.minkouId ?? parquetSchool.minkouId,
      kousokuUrl: hydrated?.kousokuUrl ?? null,
      minkouUrl: hydrated?.minkouUrl ?? parquetSchool.minkouUrl,
      attributes: hydrated?.attributes ?? {},
      citations: hydrated?.citations ?? [],
      scores: hydrated?.scores ?? [],
      clusters: hydrated?.clusters ?? [],
    };
  }

  return hydrated ?? null;
}

export interface RawSchoolSourceRecord {
  id: number;
  sourceType: string;
  sourceUrl: string | null;
  externalId: string | null;
  title: string | null;
  publishedAt: string | null;
  modifiedAt: string | null;
  fetchedAt: string;
  storageKey: string | null;
  textLength: number | null;
  meta: unknown;
  fullText: string | null;
  sections: unknown;
}

/**
 * 原文ソース取得 API 用 (UI には表示せず API からのみ返す)。
 * R2 (void/storage) に保存されている場合は R2 から読み取り、
 * 未保存の場合は DB 側の rule_source_contents にフォールバックする。
 */
export async function getSchoolSourcesWithText(code: string): Promise<{
  schoolCode: string;
  schoolName: string;
  sources: Array<RawSchoolSourceRecord>;
} | null> {
  const normalized = code.trim().toUpperCase();
  const [school] = await db
    .select()
    .from(schools)
    .where(eq(schools.schoolCode, normalized))
    .limit(1);
  if (!school) {
    return null;
  }

  const sourceRows = await db
    .select()
    .from(ruleSources)
    .where(eq(ruleSources.schoolId, school.id))
    .orderBy(desc(ruleSources.fetchedAt));

  if (sourceRows.length === 0) {
    return { schoolCode: school.schoolCode, schoolName: school.name, sources: [] };
  }

  const contentRows = await db
    .select()
    .from(ruleSourceContents)
    .where(
      inArray(
        ruleSourceContents.sourceId,
        sourceRows.map((s) => s.id),
      ),
    );
  const contentBySourceId = new Map(contentRows.map((c) => [c.sourceId, c]));

  const results: Array<RawSchoolSourceRecord> = [];
  for (const src of sourceRows) {
    let fullText: string | null = null;
    let sections: unknown = null;

    if (src.storageKey) {
      const obj = await storage.get(src.storageKey);
      if (obj) {
        const raw = await obj.text();
        const parsed = parseJsonValue(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const textVal = "text" in parsed && typeof parsed.text === "string" ? parsed.text : null;
          const fullVal =
            "fullText" in parsed && typeof parsed.fullText === "string" ? parsed.fullText : null;
          fullText = textVal ?? fullVal ?? raw;
          sections = "sections" in parsed ? parsed.sections : null;
        } else {
          fullText = raw;
        }
      }
    }

    if (fullText === null) {
      const dbContent = contentBySourceId.get(src.id);
      if (dbContent) {
        fullText = dbContent.fullText;
        sections = parseJsonValue(dbContent.sectionsJson);
      }
    }

    results.push({
      id: src.id,
      sourceType: src.sourceType,
      sourceUrl: src.sourceUrl,
      externalId: src.externalId,
      title: src.title,
      publishedAt: src.publishedAt,
      modifiedAt: src.modifiedAt,
      fetchedAt: src.fetchedAt,
      storageKey: src.storageKey,
      textLength: src.textLength,
      meta: parseJsonValue(src.metaJson),
      fullText,
      sections,
    });
  }

  return {
    schoolCode: school.schoolCode,
    schoolName: school.name,
    sources: results,
  };
}

export interface ScoreRankingItem {
  schoolCode: string;
  name: string;
  prefectureName: string;
  value: number;
}

export interface ScoreRankingPage {
  metric: string;
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  items: Array<ScoreRankingItem>;
}

export async function listScoreRanking(params: {
  metric: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<ScoreRankingPage> {
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
  const offset = Math.max(params.offset ?? 0, 0);

  const conditions = [eq(schoolScores.metric, params.metric)];
  const trimmedQ = params.q?.trim();
  if (trimmedQ) {
    const pattern = `%${trimmedQ}%`;
    const searchCond = or(
      like(schools.name, pattern),
      like(schools.kana, pattern),
      like(schools.schoolCode, pattern),
      like(schools.prefectureName, pattern),
      like(schools.municipality, pattern),
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }
  const whereClause = and(...conditions);

  const [countRows, rows] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(schoolScores)
      .innerJoin(schools, eq(schoolScores.schoolId, schools.id))
      .where(whereClause),
    db
      .select({
        schoolCode: schools.schoolCode,
        name: schools.name,
        prefectureName: schools.prefectureName,
        value: schoolScores.value,
      })
      .from(schoolScores)
      .innerJoin(schools, eq(schoolScores.schoolId, schools.id))
      .where(whereClause)
      .orderBy(desc(schoolScores.value), asc(schools.name))
      .limit(limit)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.count ?? 0);
  return {
    metric: params.metric,
    total,
    offset,
    limit,
    hasMore: offset + rows.length < total,
    items: rows,
  };
}

export interface ScoreSuggestionItem {
  schoolCode: string;
  name: string;
  prefectureName: string;
  value: number;
  rank: number;
}

export async function searchScoreRanking(params: {
  metric: string;
  q: string;
  limit?: number;
}): Promise<Array<ScoreSuggestionItem>> {
  const trimmedQ = params.q.trim();
  if (!trimmedQ) {
    return [];
  }
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 20);
  const pattern = `%${trimmedQ}%`;

  const rows = await db.all<{
    schoolCode: string;
    name: string;
    prefectureName: string;
    value: number;
    rank: number;
  }>(sql`
    WITH ranked AS (
      SELECT
        ${schools.schoolCode} AS schoolCode,
        ${schools.name} AS name,
        ${schools.kana} AS kana,
        ${schools.prefectureName} AS prefectureName,
        ${schools.municipality} AS municipality,
        ${schoolScores.value} AS value,
        ROW_NUMBER() OVER (ORDER BY ${schoolScores.value} DESC, ${schools.name} ASC) - 1 AS rank
      FROM ${schoolScores}
      INNER JOIN ${schools} ON ${schoolScores.schoolId} = ${schools.id}
      WHERE ${schoolScores.metric} = ${params.metric}
    )
    SELECT schoolCode, name, prefectureName, value, rank
    FROM ranked
    WHERE name LIKE ${pattern}
       OR kana LIKE ${pattern}
       OR schoolCode LIKE ${pattern}
       OR prefectureName LIKE ${pattern}
       OR municipality LIKE ${pattern}
    ORDER BY rank ASC
    LIMIT ${limit}
  `);

  return rows.map((r) => ({
    schoolCode: String(r.schoolCode),
    name: String(r.name),
    prefectureName: String(r.prefectureName),
    value: Number(r.value),
    rank: Number(r.rank),
  }));
}

export interface AttributeDistributionItem {
  key: string;
  label: string;
  category: string;
  categoryLabel: string;
  counts: Record<string, number>;
  total: number;
}

export interface DatabaseStats {
  totalSchools: number;
  totalPrefectures: number;
  totalSources: number;
  totalAttributes: number;
  totalAttributeDefinitions: number;
  totalScores: number;
  availableMetrics: Array<{ metric: string; count: number; avg: number; min: number; max: number }>;
  attributeDistributions: Array<AttributeDistributionItem>;
}

export async function getDatabaseStats(): Promise<DatabaseStats> {
  const [
    schoolCountRows,
    prefCountRows,
    sourceCountRows,
    attrCountRows,
    attrDefRows,
    scoreCountRows,
    metricStatsRows,
    attrDistRows,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)` }).from(schools),
    db.select({ count: sql<number>`count(distinct ${schools.prefecture})` }).from(schools),
    db.select({ count: sql<number>`count(*)` }).from(ruleSources),
    db.select({ count: sql<number>`count(*)` }).from(schoolAttributes),
    listAttributeDefinitions(),
    db.select({ count: sql<number>`count(*)` }).from(schoolScores),
    db
      .select({
        metric: schoolScores.metric,
        count: sql<number>`count(*)`,
        avg: sql<number>`avg(${schoolScores.value})`,
        min: sql<number>`min(${schoolScores.value})`,
        max: sql<number>`max(${schoolScores.value})`,
      })
      .from(schoolScores)
      .groupBy(schoolScores.metric)
      .orderBy(asc(schoolScores.metric)),
    db
      .select({
        attributeKey: schoolAttributes.attributeKey,
        normalizedValue: schoolAttributes.normalizedValue,
        count: sql<number>`count(*)`,
      })
      .from(schoolAttributes)
      .groupBy(schoolAttributes.attributeKey, schoolAttributes.normalizedValue),
  ]);

  const distMap = new Map<string, Record<string, number>>();
  for (const row of attrDistRows) {
    const counts = distMap.get(row.attributeKey) ?? {};
    counts[row.normalizedValue] = Number(row.count);
    distMap.set(row.attributeKey, counts);
  }

  const attributeDistributions: Array<AttributeDistributionItem> = attrDefRows.map((def) => {
    const counts = distMap.get(def.key) ?? {};
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return {
      key: def.key,
      label: def.label,
      category: def.category,
      categoryLabel: def.categoryLabel,
      counts,
      total,
    };
  });

  return {
    totalSchools: Number(schoolCountRows[0]?.count ?? 0),
    totalPrefectures: Number(prefCountRows[0]?.count ?? 0),
    totalSources: Number(sourceCountRows[0]?.count ?? 0),
    totalAttributes: Number(attrCountRows[0]?.count ?? 0),
    totalAttributeDefinitions: attrDefRows.length,
    totalScores: Number(scoreCountRows[0]?.count ?? 0),
    availableMetrics: metricStatsRows.map((m) => ({
      metric: m.metric,
      count: Number(m.count),
      avg: Number(Number(m.avg ?? 0).toFixed(2)),
      min: Number(m.min ?? 0),
      max: Number(m.max ?? 0),
    })),
    attributeDistributions,
  };
}

export interface CompareSchoolsResult {
  requestedCodes: Array<string>;
  notFoundCodes: Array<string>;
  schools: Array<SchoolWithAttributes>;
  attributeDefinitions: Array<AttributeDefinitionRow>;
}

export async function compareSchoolsByCodes(codes: Array<string>): Promise<CompareSchoolsResult> {
  const uniqueCodeSet = new Set<string>();
  for (const raw of codes) {
    const trimmed = raw.trim();
    if (trimmed) {
      uniqueCodeSet.add(trimmed);
      if (uniqueCodeSet.size >= 10) {
        break;
      }
    }
  }
  const uniqueCodes = [...uniqueCodeSet];
  if (uniqueCodes.length === 0) {
    return {
      requestedCodes: [],
      notFoundCodes: [],
      schools: [],
      attributeDefinitions: await listAttributeDefinitions(),
    };
  }

  const [foundSchools, definitions] = await Promise.all([
    Promise.all(uniqueCodes.map((code) => getSchoolByCode(code))),
    listAttributeDefinitions(),
  ]);

  const resolved: Array<SchoolWithAttributes> = [];
  const notFoundCodes: Array<string> = [];
  for (let i = 0; i < uniqueCodes.length; i++) {
    const school = foundSchools[i];
    if (school) {
      resolved.push(school);
    } else {
      notFoundCodes.push(uniqueCodes[i]);
    }
  }

  return {
    requestedCodes: uniqueCodes,
    notFoundCodes,
    schools: resolved,
    attributeDefinitions: definitions.filter((d) => d.isComparable),
  };
}
