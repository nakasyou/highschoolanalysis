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

export function normalizeForSearch(s: string): string {
  const base = katakanaToHiragana(s.normalize("NFKC").toLowerCase()).replace(
    /[\s・･‐‑‒–—―\-()（）「」『』]/g,
    "",
  );
  return [...base].map((ch) => VARIANT_MAP[ch] ?? ch).join("");
}

const SCHOOL_PREFIX_RE =
  /^(?:北海道|(?:東京都|大阪府|京都府|.{2,3}県)立?|.{1,6}[市区町村]立|組合立|公立|国立|私立)/;

function stripSchoolPrefix(normName: string): string {
  const stripped = normName.replace(SCHOOL_PREFIX_RE, "");
  if (!stripped || stripped === "高等学校" || stripped === "高校") {
    return normName;
  }
  return stripped;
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

export interface SchoolSearchFields {
  schoolCode: string;
  name: string;
  kana?: string | null;
  prefecture?: string | null;
  prefectureName?: string | null;
  municipality?: string | null;
  address?: string | null;
}

export interface PreparedSchoolSearchTarget {
  normName: string;
  normShortName: string;
  normKana: string;
  normCode: string;
  normPref: string;
  prefectureSlug: string;
  normMuni: string;
  normAddr: string;
  normCombined: string;
}

export interface PreparedSchoolQuery {
  rawTrimmed: string;
  tokens: Array<string>;
  normQ: string;
  expandedQ: string;
}

export function prepareSchoolSearchTarget(fields: SchoolSearchFields): PreparedSchoolSearchTarget {
  const normName = normalizeForSearch(fields.name);
  const normKana = fields.kana ? normalizeForSearch(fields.kana) : "";
  const normCode = fields.schoolCode.trim().toLowerCase();
  const normPref = fields.prefectureName ? normalizeForSearch(fields.prefectureName) : "";
  const prefectureSlug = (fields.prefecture ?? "").trim().toLowerCase();
  const normMuni = fields.municipality ? normalizeForSearch(fields.municipality) : "";
  const normAddr = fields.address ? normalizeForSearch(fields.address) : "";

  return {
    normName,
    normShortName: stripSchoolPrefix(normName),
    normKana,
    normCode,
    normPref,
    prefectureSlug,
    normMuni,
    normAddr,
    normCombined: `${normName} ${normKana} ${normPref} ${prefectureSlug} ${normMuni} ${normAddr} ${normCode}`,
  };
}

export function prepareSchoolQuery(query: string): PreparedSchoolQuery | null {
  const rawTrimmed = query.trim();
  if (!rawTrimmed) {
    return null;
  }
  const tokens = rawTrimmed
    .split(/[\s\u3000]+/)
    .map((t) => normalizeForSearch(t))
    .filter(Boolean);
  const normQ = normalizeForSearch(rawTrimmed);
  if (!normQ) {
    return null;
  }
  return {
    rawTrimmed,
    tokens,
    normQ,
    expandedQ: expandSchoolQuery(normQ),
  };
}

/**
 * 検索クエリに対するスコアを返す（小さいほど高関連度）。不一致は -1。
 */
export function scorePreparedSchool(
  target: PreparedSchoolSearchTarget,
  q: PreparedSchoolQuery,
): number {
  const { normQ, expandedQ, tokens } = q;

  // 1. 完全一致 (学校名・かな)
  if (
    target.normName === normQ ||
    target.normName === expandedQ ||
    (target.normKana && target.normKana === normQ)
  ) {
    return 0;
  }
  // 2. 設置者・都道府県プレフィックスを除いた学校名の完全一致 (例: "西高等学校" -> "東京都立西高等学校")
  if (target.normShortName === normQ || target.normShortName === expandedQ) {
    return 1;
  }
  // 3. 前方一致 (学校名・かな)
  if (
    target.normName.startsWith(normQ) ||
    target.normName.startsWith(expandedQ) ||
    (target.normKana && target.normKana.startsWith(normQ))
  ) {
    return 2 + target.normName.length * 0.001;
  }
  // 4. 設置者・都道府県プレフィックスを除いた学校名の前方一致 (例: "日比谷" -> "東京都立日比谷高等学校")
  if (target.normShortName.startsWith(normQ) || target.normShortName.startsWith(expandedQ)) {
    return 4 + target.normShortName.length * 0.001;
  }
  // 5. 部分一致 (学校名・かな)
  if (
    target.normName.includes(normQ) ||
    target.normName.includes(expandedQ) ||
    (target.normKana && target.normKana.includes(normQ))
  ) {
    return 10 + target.normShortName.length * 0.001;
  }
  // 3. 複数キーワード AND 一致 (例: "東京 杉並" / "埼玉 草加")
  if (
    tokens.length > 1 &&
    tokens.every(
      (t) => target.normCombined.includes(t) || target.normCombined.includes(expandSchoolQuery(t)),
    )
  ) {
    return 20;
  }
  // 4. コード・都道府県・自治体・住所の部分一致
  if (target.normCode.startsWith(normQ)) {
    return 25;
  }
  if (
    (target.normPref && target.normPref.includes(normQ)) ||
    (target.prefectureSlug && target.prefectureSlug.includes(normQ)) ||
    (target.normMuni && target.normMuni.includes(normQ)) ||
    (target.normAddr && target.normAddr.includes(normQ))
  ) {
    return 30;
  }
  // 5. 曖昧検索: 部分列マッチ (例: "草加高" -> "埼玉県立草加高等学校")
  const subName = subsequenceScore(normQ, target.normName);
  const subKana = target.normKana ? subsequenceScore(normQ, target.normKana) : -1;
  const bestSub =
    subName >= 0 && subKana >= 0 ? Math.min(subName, subKana) : subName >= 0 ? subName : subKana;
  if (bestSub >= 0) {
    return 40 + bestSub;
  }
  // 6. 曖昧検索: Bigram 類似度 (タイプミス・濁点違い等)
  if (normQ.length >= 2) {
    const simName = bigramSimilarity(normQ, target.normName);
    const simKana = target.normKana ? bigramSimilarity(normQ, target.normKana) : 0;
    const bestSim = Math.max(simName, simKana);
    if (bestSim >= 0.35) {
      return 100 + (1 - bestSim) * 50;
    }
  }
  return -1;
}

export function scoreSchoolFields(fields: SchoolSearchFields, q: PreparedSchoolQuery): number {
  return scorePreparedSchool(prepareSchoolSearchTarget(fields), q);
}
