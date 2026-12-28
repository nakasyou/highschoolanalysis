import { parquetReadObjects } from "hyparquet";
import { getSchoolcodeParquetBuffer } from "virtual:schoolcode-parquet";
import { resolvePrefectureName } from "../lib/prefectures";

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
  normName: string;
  normKana: string;
  normCode: string;
  normPref: string;
  normMuni: string;
  normAddr: string;
  normCombined: string;
}

interface ParquetCache {
  indexed: Array<IndexedSchool>;
  byCode: Map<string, ParquetSchoolRow>;
}

const VARIANT_MAP: Record<string, string> = {
  髙: "高",
  﨑: "崎",
  櫻: "桜",
  澤: "沢",
  邊: "辺",
  邉: "辺",
  濱: "浜",
  廣: "広",
  國: "国",
  學: "学",
  藝: "芸",
  實: "実",
  龍: "竜",
  雙: "双",
  榮: "栄",
  獨: "独",
  關: "関",
  靜: "静",
  惠: "恵",
  條: "条",
  鐵: "鉄",
  鷗: "鴎",
  淺: "浅",
  齋: "斎",
  齊: "斉",
  德: "徳",
  萬: "万",
  會: "会",
  壽: "寿",
  豐: "豊",
  寶: "宝",
  鹽: "塩",
  臺: "台",
  ヶ: "ケ",
};

function katakanaToHiragana(s: string): string {
  return s.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function normalizeForSearch(s: string): string {
  const base = katakanaToHiragana(s.normalize("NFKC").toLowerCase())
    .replace(/[\s・･‐‑‒–—―\-()（）「」『』]/g, "");
  return [...base].map((ch) => VARIANT_MAP[ch] ?? ch).join("");
}

function expandSchoolQuery(q: string): string {
  return q.replace(/高校$/, "高等学校");
}

/**
 * 順序を保った部分列マッチ (例: "草加高" -> "埼玉県立草加高等学校")。
 * マッチした場合はスパン長に応じたペナルティ (小さいほど良い)、不一致は -1。
 */
function subsequenceScore(query: string, target: string): number {
  if (!query || query.length > target.length) return -1;
  let qi = 0;
  let firstIdx = -1;
  let lastIdx = -1;
  for (let ti = 0; ti < target.length && qi < query.length; ti++) {
    if (target[ti] === query[qi]) {
      if (firstIdx === -1) firstIdx = ti;
      lastIdx = ti;
      qi++;
    }
  }
  if (qi < query.length) return -1;
  const gaps = lastIdx - firstIdx + 1 - query.length;
  return gaps + firstIdx * 0.05;
}

/**
 * Bigram Dice 係数 (0..1) — 1文字タイプミスや濁点違い等を拾う
 */
function bigramSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const aCounts = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    aCounts.set(bg, (aCounts.get(bg) ?? 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const c = aCounts.get(bg) ?? 0;
    if (c > 0) {
      overlap++;
      aCounts.set(bg, c - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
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
    const normName = normalizeForSearch(row.name);
    const normKana = normalizeForSearch(row.kana);
    const normCode = schoolCode.toLowerCase();
    const normPref = normalizeForSearch(prefName);
    const normMuni = normalizeForSearch(row.municipality);
    const normAddr = normalizeForSearch(row.address);

    indexed.push({
      row,
      prefName,
      normName,
      normKana,
      normCode,
      normPref,
      normMuni,
      normAddr,
      normCombined: `${normName} ${normKana} ${normPref} ${row.prefecture} ${normMuni} ${normAddr} ${normCode}`,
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
  options?: { limit?: number; includeClosed?: boolean },
): Promise<Array<SchoolSearchHit>> {
  const { indexed } = await getCache();
  const limit = Math.min(Math.max(options?.limit ?? 8, 1), 50);
  const includeClosed = options?.includeClosed ?? false;
  const rawTrimmed = query.trim();

  if (!rawTrimmed) {
    const out: Array<SchoolSearchHit> = [];
    for (const item of indexed) {
      if (!includeClosed && item.row.branchType === "closed") continue;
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

  const tokens = rawTrimmed
    .split(/[\s\u3000]+/)
    .map((t) => normalizeForSearch(t))
    .filter(Boolean);
  const normQ = normalizeForSearch(rawTrimmed);
  const expandedQ = expandSchoolQuery(normQ);

  const matches: Array<{ hit: SchoolSearchHit; score: number }> = [];

  for (const item of indexed) {
    if (!includeClosed && item.row.branchType === "closed") {
      continue;
    }

    let score = -1;

    // 1. 前方一致 (学校名・かな)
    if (
      item.normName.startsWith(normQ) ||
      item.normName.startsWith(expandedQ) ||
      (item.normKana && item.normKana.startsWith(normQ))
    ) {
      score = 0;
    }
    // 2. 部分一致 (学校名・かな)
    else if (
      item.normName.includes(normQ) ||
      item.normName.includes(expandedQ) ||
      (item.normKana && item.normKana.includes(normQ))
    ) {
      score = 10;
    }
    // 3. 複数キーワード AND 一致 (例: "東京 杉並" / "埼玉 草加")
    else if (
      tokens.length > 1 &&
      tokens.every((t) => item.normCombined.includes(t) || item.normCombined.includes(expandSchoolQuery(t)))
    ) {
      score = 20;
    }
    // 4. コード・都道府県・自治体・住所の部分一致
    else if (item.normCode.startsWith(normQ)) {
      score = 25;
    } else if (
      item.normPref.includes(normQ) ||
      item.row.prefecture.includes(normQ) ||
      item.normMuni.includes(normQ) ||
      item.normAddr.includes(normQ)
    ) {
      score = 30;
    }
    // 5. 曖昧検索: 部分列マッチ (例: "草加高" -> "埼玉県立草加高等学校")
    else {
      const subName = subsequenceScore(normQ, item.normName);
      const subKana = item.normKana ? subsequenceScore(normQ, item.normKana) : -1;
      const bestSub =
        subName >= 0 && subKana >= 0
          ? Math.min(subName, subKana)
          : subName >= 0
            ? subName
            : subKana;
      if (bestSub >= 0) {
        score = 40 + bestSub;
      } else if (normQ.length >= 2) {
        // 6. 曖昧検索: Bigram 類似度 (タイプミス・濁点違い等)
        const simName = bigramSimilarity(normQ, item.normName);
        const simKana = item.normKana ? bigramSimilarity(normQ, item.normKana) : 0;
        const bestSim = Math.max(simName, simKana);
        if (bestSim >= 0.35) {
          score = 100 + (1 - bestSim) * 50;
        }
      }
    }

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
