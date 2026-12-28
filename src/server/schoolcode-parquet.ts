import { parquetReadObjects } from "hyparquet";
import { getSchoolcodeParquetBuffer } from "virtual:schoolcode-parquet";
import { resolvePrefectureName } from "../lib/prefectures";
import {
  type PreparedSchoolSearchTarget,
  prepareSchoolQuery,
  prepareSchoolSearchTarget,
  scorePreparedSchool,
} from "../lib/school-search";

export interface ParquetSchoolRow {
  schoolCode: string;
  schoolType: string;
  prefectureCode: string;
  prefecture: string;
  ownerType: string;
  branchType: string;
  name: string;
  address: string;
  postalCode: string;
  establishedAt: string;
  abolishedAt: string;
  legacySurveyCode: string;
  migratedTo: string;
  minkouId: number | null;
  kana: string;
  municipality: string;
  genderType: string;
}

export interface SchoolSearchHit {
  schoolCode: string;
  name: string;
  prefecture: string;
  prefectureName: string;
  address: string;
  ownerType: string;
  branchType: string;
}

interface IndexedSchool {
  row: ParquetSchoolRow;
  prefName: string;
  target: PreparedSchoolSearchTarget;
}

interface ParquetCache {
  indexed: Array<IndexedSchool>;
  byCode: Map<string, ParquetSchoolRow>;
}

let cachedPromise: Promise<ParquetCache> | null = null;

async function loadParquetCache(): Promise<ParquetCache> {
  const buffer = getSchoolcodeParquetBuffer();
  const rawRows = await parquetReadObjects({
    file: buffer,
    columns: [
      "schoolCode",
      "schoolType",
      "prefectureCode",
      "prefecture",
      "ownerType",
      "branchType",
      "name",
      "address",
      "postalCode",
      "establishedAt",
      "abolishedAt",
      "legacySurveyCode",
      "migratedTo",
      "minkouId",
      "kana",
      "municipality",
      "genderType",
    ],
  });

  const indexed: Array<IndexedSchool> = [];
  const byCode = new Map<string, ParquetSchoolRow>();

  for (const r of rawRows) {
    const schoolCode = String(r.schoolCode ?? "").toUpperCase();
    if (!schoolCode) continue;
    const rawMinkouId = String(r.minkouId ?? "").trim();
    const parsedMinkouId = rawMinkouId ? Number.parseInt(rawMinkouId, 10) : Number.NaN;
    const row: ParquetSchoolRow = {
      schoolCode,
      schoolType: String(r.schoolType ?? ""),
      prefectureCode: String(r.prefectureCode ?? ""),
      prefecture: String(r.prefecture ?? ""),
      ownerType: String(r.ownerType ?? "unknown"),
      branchType: String(r.branchType ?? "unknown"),
      name: String(r.name ?? ""),
      address: String(r.address ?? ""),
      postalCode: String(r.postalCode ?? ""),
      establishedAt: String(r.establishedAt ?? ""),
      abolishedAt: String(r.abolishedAt ?? ""),
      legacySurveyCode: String(r.legacySurveyCode ?? ""),
      migratedTo: String(r.migratedTo ?? ""),
      minkouId: Number.isNaN(parsedMinkouId) ? null : parsedMinkouId,
      kana: String(r.kana ?? ""),
      municipality: String(r.municipality ?? ""),
      genderType: String(r.genderType ?? ""),
    };
    const prefName = resolvePrefectureName(row.prefecture);
    const target = prepareSchoolSearchTarget({
      schoolCode,
      name: row.name,
      kana: row.kana,
      prefecture: row.prefecture,
      prefectureName: prefName,
      municipality: row.municipality,
      address: row.address,
    });

    indexed.push({
      row,
      prefName,
      target,
    });
    byCode.set(schoolCode, row);
  }
  return { indexed, byCode };
}

function getCache(): Promise<ParquetCache> {
  if (!cachedPromise) {
    cachedPromise = loadParquetCache().catch((err) => {
      cachedPromise = null;
      throw err;
    });
  }
  return cachedPromise;
}

export async function findSchoolInParquet(code: string): Promise<{
  schoolCode: string;
  name: string;
  kana: string | null;
  prefecture: string;
  prefectureName: string;
  municipality: string | null;
  address: string;
  ownerType: string;
  genderType: string | null;
  minkouId: number | null;
  minkouUrl: string | null;
} | null> {
  const { byCode } = await getCache();
  const row = byCode.get(code.trim().toUpperCase());
  if (!row) {
    return null;
  }
  return {
    schoolCode: row.schoolCode,
    name: row.name,
    kana: row.kana || null,
    prefecture: row.prefecture,
    prefectureName: resolvePrefectureName(row.prefecture),
    municipality: row.municipality || null,
    address: row.address,
    ownerType: row.ownerType,
    genderType: row.genderType || null,
    minkouId: row.minkouId,
    minkouUrl: row.minkouId ? `https://www.minkou.jp/hischool/school/${row.minkouId}/` : null,
  };
}

export async function searchSchoolsInParquet(
  query: string,
  options?: { limit?: number; includeClosed?: boolean; allowedCodes?: ReadonlySet<string> },
): Promise<Array<SchoolSearchHit>> {
  const { indexed } = await getCache();
  const limit = Math.min(Math.max(options?.limit ?? 8, 1), 50);
  const includeClosed = options?.includeClosed ?? false;
  const allowedCodes = options?.allowedCodes;
  const preparedQuery = prepareSchoolQuery(query);

  if (!preparedQuery) {
    const out: Array<SchoolSearchHit> = [];
    for (const item of indexed) {
      if (!includeClosed && item.row.branchType === "closed") continue;
      if (allowedCodes && !allowedCodes.has(item.row.schoolCode)) continue;
      out.push({
        schoolCode: item.row.schoolCode,
        name: item.row.name,
        prefecture: item.row.prefecture,
        prefectureName: item.prefName,
        address: item.row.address,
        ownerType: item.row.ownerType,
        branchType: item.row.branchType,
      });
      if (out.length >= limit) break;
    }
    return out;
  }

  const matches: Array<{ hit: SchoolSearchHit; score: number }> = [];

  for (const item of indexed) {
    if (!includeClosed && item.row.branchType === "closed") {
      continue;
    }
    if (allowedCodes && !allowedCodes.has(item.row.schoolCode)) {
      continue;
    }

    const score = scorePreparedSchool(item.target, preparedQuery);

    if (score >= 0) {
      matches.push({
        score,
        hit: {
          schoolCode: item.row.schoolCode,
          name: item.row.name,
          prefecture: item.row.prefecture,
          prefectureName: item.prefName,
          address: item.row.address,
          ownerType: item.row.ownerType,
          branchType: item.row.branchType,
        },
      });
    }
  }

  matches.sort((a, b) => a.score - b.score || a.hit.name.localeCompare(b.hit.name, "ja"));

  return matches.slice(0, limit).map((m) => m.hit);
}
