import { parquetReadObjects } from "hyparquet";
import { getDatasetParquetBuffer } from "virtual:dataset-parquet";
import { storage } from "void/storage";
import { prepareSchoolQuery, scoreSchoolFields } from "../lib/school-search";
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

function optStr(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v);
  return s.length > 0 ? s : null;
}

function optNum(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

interface RawRuleSource {
  id: number;
  schoolId: number;
  sourceType: string;
  sourceUrl: string | null;
  externalId: string | null;
  title: string | null;
  publishedAt: string | null;
  modifiedAt: string | null;
  storageKey: string | null;
  contentHash: string | null;
  textLength: number | null;
  metaJson: string | null;
  fetchedAt: string;
}

interface DatasetCache {
  attributeDefinitions: Array<AttributeDefinitionRow>;
  schools: Array<SchoolWithAttributes>;
  schoolByCode: Map<string, SchoolWithAttributes>;
  schoolById: Map<number, SchoolWithAttributes>;
  rawSourcesBySchoolId: Map<number, Array<RawRuleSource>>;
  totalSources: number;
  totalAttributes: number;
  totalScores: number;
  rawAttrDistributions: Map<string, Record<string, number>>;
  scoresByMetric: Map<
    string,
    Array<{
      schoolId: number;
      schoolCode: string;
      name: string;
      kana: string | null;
      prefectureName: string;
      municipality: string | null;
      value: number;
    }>
  >;
}

let datasetPromise: Promise<DatasetCache> | null = null;

async function readTable(
  name: Parameters<typeof getDatasetParquetBuffer>[0],
): Promise<Array<Record<string, unknown>>> {
  const buf = getDatasetParquetBuffer(name);
  return parquetReadObjects({ file: buf });
}

async function loadDataset(): Promise<DatasetCache> {
  if (datasetPromise) return datasetPromise;
  datasetPromise = (async () => {
    const [rawSchools, rawAttrDefs, rawAttrs, rawScores, rawClusters, rawSources] =
      await Promise.all([
        readTable("schools"),
        readTable("attribute_definitions"),
        readTable("school_attributes"),
        readTable("school_scores"),
        readTable("school_clusters"),
        readTable("rule_sources"),
      ]);

    // Attribute definitions
    const sortedDefs = [...rawAttrDefs].sort((a, b) => {
      const diff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
      return diff !== 0 ? diff : String(a.key ?? "").localeCompare(String(b.key ?? ""));
    });
    const hasSplitSocksShoes = sortedDefs.some((r) => r.key === "socks" || r.key === "shoes");
    const attributeDefinitions: Array<AttributeDefinitionRow> = [];
    for (const row of sortedDefs) {
      const key = String(row.key ?? "");
      const category = String(row.category ?? "");
      const categoryLabel = String(row.category_label ?? "");
      const valueType = String(row.value_type ?? "enum");
      const displayOrder = Number(row.display_order ?? 0);
      const isComparable = Number(row.is_comparable ?? 1) === 1;
      if (key === "gender_attribution") {
        continue;
      }
      if (key === "socks_shoes") {
        if (!hasSplitSocksShoes) {
          attributeDefinitions.push(
            {
              key: "socks",
              label: "靴下の指定",
              category,
              categoryLabel,
              valueType,
              enumValues: ["allowed", "restricted", "unspecified"],
              description: "靴下の色や丈・形状の指定の有無",
              displayOrder,
              isComparable,
            },
            {
              key: "shoes",
              label: "靴の指定",
              category,
              categoryLabel,
              valueType,
              enumValues: ["allowed", "restricted", "required", "unspecified"],
              description: "通学靴の指定や色・種類の制限の有無",
              displayOrder: displayOrder + 5,
              isComparable,
            },
          );
        }
        continue;
      }
      attributeDefinitions.push({
        key,
        label: key === "uniform_policy" ? "制服" : String(row.label ?? ""),
        category,
        categoryLabel,
        valueType,
        enumValues: parseStringArray(optStr(row.enum_values_json)),
        description: optStr(row.description),
        displayOrder,
        isComparable,
      });
    }

    // Rule sources
    const sourceById = new Map<number, RawRuleSource>();
    const rawSourcesBySchoolId = new Map<number, Array<RawRuleSource>>();
    const sourcesBySchool = new Map<number, Array<CitationSource>>();
    for (const r of rawSources) {
      const src: RawRuleSource = {
        id: Number(r.id),
        schoolId: Number(r.school_id),
        sourceType: String(r.source_type ?? ""),
        sourceUrl: optStr(r.source_url),
        externalId: optStr(r.external_id),
        title: optStr(r.title),
        publishedAt: optStr(r.published_at),
        modifiedAt: optStr(r.modified_at),
        storageKey: optStr(r.storage_key),
        contentHash: optStr(r.content_hash),
        textLength: optNum(r.text_length),
        metaJson: optStr(r.meta_json),
        fetchedAt: String(r.fetched_at ?? ""),
      };
      sourceById.set(src.id, src);
      const rawList = rawSourcesBySchoolId.get(src.schoolId) ?? [];
      rawList.push(src);
      rawSourcesBySchoolId.set(src.schoolId, rawList);
    }
    for (const [schoolId, list] of rawSourcesBySchoolId.entries()) {
      list.sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt));
      sourcesBySchool.set(
        schoolId,
        list.map((src) => ({
          id: src.id,
          sourceType: src.sourceType,
          sourceUrl: src.sourceUrl,
          title: src.title,
          publishedAt: src.publishedAt,
          modifiedAt: src.modifiedAt,
          fetchedAt: src.fetchedAt,
          textLength: src.textLength,
        })),
      );
    }

    // School attributes
    const attrsBySchool = new Map<number, Record<string, StructuredAttributeItem>>();
    const rawAttrDistributions = new Map<string, Record<string, number>>();
    for (const r of rawAttrs) {
      const schoolId = Number(r.school_id);
      const attributeKey = String(r.attribute_key ?? "");
      const normalizedValue = String(r.normalized_value ?? "");
      const sourceId = optNum(r.source_id);
      const linkedSource = sourceId != null ? sourceById.get(sourceId) : undefined;
      const record = attrsBySchool.get(schoolId) ?? {};
      record[attributeKey] = {
        key: attributeKey,
        normalizedValue,
        displayValue: String(r.display_value ?? ""),
        detailSummary: optStr(r.detail_summary),
        genderScope: String(r.gender_scope ?? "all"),
        confidence: String(r.confidence ?? "verified"),
        sourceId,
        sourceUrl: linkedSource?.sourceUrl ?? null,
        sourceType: linkedSource?.sourceType ?? null,
        updatedAt: String(r.updated_at ?? ""),
      };
      attrsBySchool.set(schoolId, record);

      const dist = rawAttrDistributions.get(attributeKey) ?? {};
      dist[normalizedValue] = (dist[normalizedValue] ?? 0) + 1;
      rawAttrDistributions.set(attributeKey, dist);
    }

    // Legacy socks_shoes split & smartphone normalization
    for (const record of attrsBySchool.values()) {
      const legacy = record.socks_shoes;
      if (legacy && !record.socks && !record.shoes) {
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

    // Scores
    const scoresBySchool = new Map<number, Array<SchoolScoreItem>>();
    for (const r of rawScores) {
      const schoolId = Number(r.school_id);
      const list = scoresBySchool.get(schoolId) ?? [];
      list.push({
        metric: String(r.metric ?? ""),
        version: String(r.version ?? ""),
        value: Number(r.value ?? 0),
        details: parseJsonValue(optStr(r.details_json)),
        computedAt: String(r.computed_at ?? ""),
      });
      scoresBySchool.set(schoolId, list);
    }

    // Clusters
    const clustersBySchool = new Map<number, Array<SchoolClusterItem>>();
    for (const r of rawClusters) {
      const schoolId = Number(r.school_id);
      const list = clustersBySchool.get(schoolId) ?? [];
      list.push({
        modelVersion: String(r.model_version ?? ""),
        clusterId: String(r.cluster_id ?? ""),
        clusterName: optStr(r.cluster_name),
        labels: parseStringArray(optStr(r.labels_json)),
        confidence: optNum(r.confidence),
        assignedAt: String(r.assigned_at ?? ""),
      });
      clustersBySchool.set(schoolId, list);
    }

    // Schools
    const hydratedSchools: Array<SchoolWithAttributes> = rawSchools
      .map((r) => {
        const id = Number(r.id);
        return {
          id,
          schoolCode: String(r.school_code ?? ""),
          name: String(r.name ?? ""),
          kana: optStr(r.kana),
          prefecture: String(r.prefecture ?? ""),
          prefectureName: String(r.prefecture_name ?? ""),
          municipality: optStr(r.municipality),
          ownerType: String(r.owner_type ?? "public"),
          genderType: String(r.gender_type ?? "coeducational"),
          minkouId: optNum(r.minkou_id),
          kousokuUrl: optStr(r.kousoku_url),
          minkouUrl: optStr(r.minkou_url),
          attributes: attrsBySchool.get(id) ?? {},
          citations: sourcesBySchool.get(id) ?? [],
          scores: scoresBySchool.get(id) ?? [],
          clusters: clustersBySchool.get(id) ?? [],
        };
      })
      .sort((a, b) => {
        const p = a.prefecture.localeCompare(b.prefecture);
        return p !== 0 ? p : a.name.localeCompare(b.name);
      });

    const schoolByCode = new Map<string, SchoolWithAttributes>();
    const schoolById = new Map<number, SchoolWithAttributes>();
    for (const s of hydratedSchools) {
      schoolByCode.set(s.schoolCode.toUpperCase(), s);
      schoolById.set(s.id, s);
    }

    // Pre-ranked scores by metric
    const scoresByMetric = new Map<
      string,
      Array<{
        schoolId: number;
        schoolCode: string;
        name: string;
        kana: string | null;
        prefectureName: string;
        municipality: string | null;
        value: number;
      }>
    >();
    for (const s of hydratedSchools) {
      for (const sc of s.scores) {
        const list = scoresByMetric.get(sc.metric) ?? [];
        list.push({
          schoolId: s.id,
          schoolCode: s.schoolCode,
          name: s.name,
          kana: s.kana,
          prefectureName: s.prefectureName,
          municipality: s.municipality,
          value: sc.value,
        });
        scoresByMetric.set(sc.metric, list);
      }
    }
    for (const list of scoresByMetric.values()) {
      list.sort((a, b) => {
        const diff = b.value - a.value;
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      });
    }

    return {
      attributeDefinitions,
      schools: hydratedSchools,
      schoolByCode,
      schoolById,
      rawSourcesBySchoolId,
      totalSources: rawSources.length,
      totalAttributes: rawAttrs.length,
      totalScores: rawScores.length,
      rawAttrDistributions,
      scoresByMetric,
    };
  })();
  return datasetPromise;
}

export async function getAnalyzedSchoolCodes(): Promise<ReadonlySet<string>> {
  const ds = await loadDataset();
  return new Set(ds.schoolByCode.keys());
}

export async function listAttributeDefinitions(): Promise<Array<AttributeDefinitionRow>> {
  const ds = await loadDataset();
  return ds.attributeDefinitions;
}

export async function listPrefectureSummary(): Promise<
  Array<{ slug: string; name: string; count: number }>
> {
  const ds = await loadDataset();
  const map = new Map<string, { slug: string; name: string; count: number }>();
  for (const s of ds.schools) {
    const existing = map.get(s.prefecture);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(s.prefecture, { slug: s.prefecture, name: s.prefectureName, count: 1 });
    }
  }
  return [...map.values()];
}

export interface PrefectureScoreAverage {
  slug: string;
  name: string;
  average: number;
  count: number;
  min: number;
  max: number;
}

export async function listPrefectureScoreAverages(
  metric: string,
): Promise<Array<PrefectureScoreAverage>> {
  const ds = await loadDataset();
  const map = new Map<
    string,
    { slug: string; name: string; sum: number; count: number; min: number; max: number }
  >();

  for (const s of ds.schools) {
    const score = s.scores.find((sc) => sc.metric === metric);
    if (!score) continue;
    const existing = map.get(s.prefecture);
    if (existing) {
      existing.sum += score.value;
      existing.count += 1;
      if (score.value < existing.min) existing.min = score.value;
      if (score.value > existing.max) existing.max = score.value;
    } else {
      map.set(s.prefecture, {
        slug: s.prefecture,
        name: s.prefectureName,
        sum: score.value,
        count: 1,
        min: score.value,
        max: score.value,
      });
    }
  }

  return [...map.values()]
    .map((entry) => ({
      slug: entry.slug,
      name: entry.name,
      average: Number((entry.sum / entry.count).toFixed(2)),
      count: entry.count,
      min: entry.min,
      max: entry.max,
    }))
    .sort((a, b) => b.average - a.average);
}

export async function listSchools(
  filter: SchoolListFilter = {},
): Promise<Array<SchoolWithAttributes>> {
  const ds = await loadDataset();
  let items = ds.schools;

  if (filter.prefecture && filter.prefecture !== "all") {
    const pref = filter.prefecture.toLowerCase();
    items = items.filter((s) => s.prefecture === pref);
  }

  if (filter.codes && filter.codes.length > 0) {
    const codeSet = new Set(filter.codes.map((c) => c.trim().toUpperCase()).filter(Boolean));
    if (codeSet.size > 0) {
      items = items.filter((s) => codeSet.has(s.schoolCode.toUpperCase()));
    }
  }

  const preparedQuery = filter.q ? prepareSchoolQuery(filter.q) : null;
  if (preparedQuery) {
    items = items
      .map((s) => ({ school: s, score: scoreSchoolFields(s, preparedQuery) }))
      .filter((entry) => entry.score >= 0)
      .sort(
        (a, b) => a.score - b.score || a.school.name.localeCompare(b.school.name, "ja"),
      )
      .map((entry) => entry.school);
  }

  if (filter.attrKey && filter.attrKey !== "all") {
    const key = filter.attrKey;
    const val = filter.attrValue && filter.attrValue !== "all" ? filter.attrValue : null;
    items = items.filter((s) => {
      const attr = s.attributes[key];
      if (!attr) return false;
      return val === null || attr.normalizedValue === val;
    });
  }

  if (filter.metric) {
    const metric = filter.metric;
    const min =
      typeof filter.minScore === "number" && !Number.isNaN(filter.minScore)
        ? filter.minScore
        : null;
    const max =
      typeof filter.maxScore === "number" && !Number.isNaN(filter.maxScore)
        ? filter.maxScore
        : null;
    items = items.filter((s) =>
      s.scores.some(
        (sc) =>
          sc.metric === metric &&
          (min === null || sc.value >= min) &&
          (max === null || sc.value <= max),
      ),
    );
  }

  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 200);
  const offset = Math.max(filter.offset ?? 0, 0);
  const sliced = items.slice(offset, offset + limit);

  if (filter.codes && filter.codes.length > 0) {
    const order = new Map(filter.codes.map((c, idx) => [c.trim().toUpperCase(), idx]));
    sliced.sort(
      (a, b) =>
        (order.get(a.schoolCode.toUpperCase()) ?? 999) -
        (order.get(b.schoolCode.toUpperCase()) ?? 999),
    );
  }

  return sliced;
}

export async function getSchoolByCode(code: string): Promise<SchoolWithAttributes | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) {
    return null;
  }

  const [parquetSchool, ds] = await Promise.all([findSchoolInParquet(normalized), loadDataset()]);
  const hydrated = ds.schoolByCode.get(normalized);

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

export async function getSchoolSourcesWithText(code: string): Promise<{
  schoolCode: string;
  schoolName: string;
  sources: Array<RawSchoolSourceRecord>;
} | null> {
  const normalized = code.trim().toUpperCase();
  const ds = await loadDataset();
  const school = ds.schoolByCode.get(normalized);
  if (!school) {
    return null;
  }

  const sourceRows = ds.rawSourcesBySchoolId.get(school.id) ?? [];
  if (sourceRows.length === 0) {
    return { schoolCode: school.schoolCode, schoolName: school.name, sources: [] };
  }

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
  const ds = await loadDataset();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);
  const offset = Math.max(params.offset ?? 0, 0);

  let ranked = ds.scoresByMetric.get(params.metric) ?? [];
  const preparedQuery = params.q ? prepareSchoolQuery(params.q) : null;
  if (preparedQuery) {
    ranked = ranked
      .map((item, idx) => ({ item, idx, score: scoreSchoolFields(item, preparedQuery) }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => a.score - b.score || a.idx - b.idx)
      .map((entry) => entry.item);
  }

  const total = ranked.length;
  const rows = ranked.slice(offset, offset + limit).map((r) => ({
    schoolCode: r.schoolCode,
    name: r.name,
    prefectureName: r.prefectureName,
    value: r.value,
  }));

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
  const preparedQuery = prepareSchoolQuery(params.q);
  if (!preparedQuery) {
    return [];
  }
  const ds = await loadDataset();
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 20);
  const ranked = ds.scoresByMetric.get(params.metric) ?? [];

  const matches: Array<{ item: ScoreSuggestionItem; score: number }> = [];
  for (let i = 0; i < ranked.length; i++) {
    const r = ranked[i]!;
    const score = scoreSchoolFields(r, preparedQuery);
    if (score >= 0) {
      matches.push({
        score,
        item: {
          schoolCode: r.schoolCode,
          name: r.name,
          prefectureName: r.prefectureName,
          value: r.value,
          rank: i,
        },
      });
    }
  }
  matches.sort((a, b) => a.score - b.score || a.item.rank - b.item.rank);
  return matches.slice(0, limit).map((m) => m.item);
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
  const ds = await loadDataset();
  const prefSet = new Set(ds.schools.map((s) => s.prefecture));

  const availableMetrics = [...ds.scoresByMetric.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([metric, list]) => {
      let sum = 0;
      let min = Infinity;
      let max = -Infinity;
      for (const item of list) {
        sum += item.value;
        if (item.value < min) min = item.value;
        if (item.value > max) max = item.value;
      }
      const count = list.length;
      return {
        metric,
        count,
        avg: count > 0 ? Number((sum / count).toFixed(2)) : 0,
        min: count > 0 ? min : 0,
        max: count > 0 ? max : 0,
      };
    });

  const attributeDistributions: Array<AttributeDistributionItem> = ds.attributeDefinitions.map(
    (def) => {
      const counts = ds.rawAttrDistributions.get(def.key) ?? {};
      const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
      return {
        key: def.key,
        label: def.label,
        category: def.category,
        categoryLabel: def.categoryLabel,
        counts,
        total,
      };
    },
  );

  return {
    totalSchools: ds.schools.length,
    totalPrefectures: prefSet.size,
    totalSources: ds.totalSources,
    totalAttributes: ds.totalAttributes,
    totalAttributeDefinitions: ds.attributeDefinitions.length,
    totalScores: ds.totalScores,
    availableMetrics,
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
      notFoundCodes.push(uniqueCodes[i]!);
    }
  }

  return {
    requestedCodes: uniqueCodes,
    notFoundCodes,
    schools: resolved,
    attributeDefinitions: definitions.filter((d) => d.isComparable),
  };
}
