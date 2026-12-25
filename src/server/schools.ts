import {
  attributeDefinitions,
  ruleSourceContents,
  ruleSources,
  schoolAttributes,
  schoolClusters,
  schoolScores,
  schools,
} from "@schema";
import { and, asc, db, desc, eq, gte, inArray, like, lte, or } from "void/db";
import { storage } from "void/storage";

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

  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    category: row.category,
    categoryLabel: row.categoryLabel,
    valueType: row.valueType,
    enumValues: parseStringArray(row.enumValuesJson),
    description: row.description,
    displayOrder: row.displayOrder,
    isComparable: row.isComparable === 1,
  }));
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

async function hydrateSchools(
  schoolRows: Array<typeof schools.$inferSelect>,
): Promise<Array<SchoolWithAttributes>> {
  if (schoolRows.length === 0) {
    return [];
  }
  const schoolIds = schoolRows.map((s) => s.id);

  const [attrRows, sourceRows, scoreRows, clusterRows] = await Promise.all([
    db.select().from(schoolAttributes).where(inArray(schoolAttributes.schoolId, schoolIds)),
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
      .where(inArray(ruleSources.schoolId, schoolIds))
      .orderBy(desc(ruleSources.fetchedAt)),
    db.select().from(schoolScores).where(inArray(schoolScores.schoolId, schoolIds)),
    db.select().from(schoolClusters).where(inArray(schoolClusters.schoolId, schoolIds)),
  ]);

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
  const rows = await db.select().from(schools).where(eq(schools.schoolCode, normalized)).limit(1);
  if (rows.length === 0) {
    return null;
  }
  const [hydrated] = await hydrateSchools(rows);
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
