import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parquetWriteBuffer } from "hyparquet-writer";
import { PREFECTURES } from "../src/lib/prefectures";
import type { SchoolCodeDataset } from "./build-schoolcode";

export interface MinkouRecord {
  id: number;
  name: string;
  kana?: string | null;
  prefecture: string;
  municipality?: string | null;
  ownerType?: string | null;
  genderType?: string | null;
}

export interface SchoolMetadata {
  ownerType: string;
  kana: string;
  municipality: string;
  genderType: string;
  minkouId: number | null;
  minkouUrl: string;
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
  之: "の",
  ノ: "の",
};

function stripClosedTag(name: string): string {
  return name.replace(/^【閉校】\s*/, "");
}

function normName(s: string): string {
  const normalized = stripClosedTag(s)
    .normalize("NFKC")
    .replace(/[\s・･‐‑‒–—―\-()（）「」『』]/g, "");
  return [...normalized].map((ch) => VARIANT_MAP[ch] ?? ch).join("");
}

function stripPrefecturalPrefix(name: string, prefName: string): string {
  let s = normName(name);
  const prefStem = prefName.replace(/[都府県]$/, "");
  for (const p of [`${prefName}立`, `${prefStem}立`, "都立", "府立", "県立", "道立", prefName]) {
    if (s.startsWith(p) && s.length > p.length + 2) {
      s = s.slice(p.length);
      break;
    }
  }
  return s;
}

function stripMunicipalPrefix(name: string, prefName: string): string {
  const s = stripPrefecturalPrefix(name, prefName);
  const stripped = s.replace(/^.+?[市区町村]立/, "");
  return stripped.length > 2 ? stripped : s;
}

function isMunicipalName(name: string): boolean {
  return /(?:市立|区立|町立|村立)/.test(name);
}

export function matchMinkou(
  schools: SchoolCodeDataset["schools"],
  rawMinkouList: Array<MinkouRecord>,
): Map<string, MinkouRecord> {
  const prefNameBySlug = new Map<string, string>(PREFECTURES.map((p) => [p.slug, p.name]));

  // Deduplicate minkou records by id
  const minkouById = new Map<number, MinkouRecord>();
  for (const m of rawMinkouList) {
    if (!minkouById.has(m.id)) {
      minkouById.set(m.id, m);
    }
  }
  const minkouList = [...minkouById.values()];

  const byPrefExact = new Map<string, Array<MinkouRecord>>();
  const byPrefPrefStripped = new Map<string, Array<MinkouRecord>>();
  const byPrefMuniStripped = new Map<string, Array<MinkouRecord>>();

  const push = (map: Map<string, Array<MinkouRecord>>, key: string, val: MinkouRecord) => {
    const list = map.get(key) ?? [];
    list.push(val);
    map.set(key, list);
  };

  for (const m of minkouList) {
    const owner = m.ownerType ?? "";
    push(byPrefExact, `${m.prefecture}::${owner}::${normName(m.name)}`, m);
    push(
      byPrefPrefStripped,
      `${m.prefecture}::${owner}::${stripPrefecturalPrefix(m.name, m.prefecture)}`,
      m,
    );
    push(
      byPrefMuniStripped,
      `${m.prefecture}::${owner}::${stripMunicipalPrefix(m.name, m.prefecture)}`,
      m,
    );
  }

  const matched = new Map<string, MinkouRecord>();
  const usedIds = new Set<number>();

  function pickBest(
    cands: Array<MinkouRecord>,
    school: SchoolCodeDataset["schools"][number],
    allowUsed: boolean,
  ): MinkouRecord | null {
    const unused = cands.filter((c) => !usedIds.has(c.id));
    const pool = unused.length > 0 ? unused : allowUsed ? cands : [];
    if (pool.length === 0) {
      return null;
    }
    if (pool.length === 1) {
      return pool[0] ?? null;
    }

    const isClosed = school.branchType === "closed";
    const sMuni = isMunicipalName(school.name);
    const scored = pool.map((c) => {
      let score = 0;
      if (isMunicipalName(c.name) === sMuni) {
        score += 8;
      }
      if (c.name.startsWith("【閉校】") === isClosed) {
        score += 4;
      }
      if (c.municipality && school.address.includes(c.municipality)) {
        score += 2;
      }
      return { c, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.c ?? null;
  }

  // 現役校を優先しつつ、高精度なマッチから段階的に確定する
  const ordered = [...schools].sort(
    (a, b) => (a.branchType === "closed" ? 1 : 0) - (b.branchType === "closed" ? 1 : 0),
  );

  const passes: Array<{
    index: Map<string, Array<MinkouRecord>>;
    keyFn: (name: string, prefName: string) => string;
  }> = [
    // Pass 1: 完全一致 (例: 川越市立川越高等学校, さいたま市立浦和高等学校, 私立武蔵高等学校)
    { index: byPrefExact, keyFn: (name) => normName(name) },
    // Pass 2: 都道府県立プレフィックスのみ除去 (市区町村立は保持し、県立と市立の衝突を防ぐ)
    { index: byPrefPrefStripped, keyFn: stripPrefecturalPrefix },
    // Pass 3: 市区町村立プレフィックスも除去 (フォールバック)
    { index: byPrefMuniStripped, keyFn: stripMunicipalPrefix },
  ];

  for (const { index, keyFn } of passes) {
    for (const s of ordered) {
      if (matched.has(s.schoolCode)) {
        continue;
      }
      const prefName = prefNameBySlug.get(s.prefecture) ?? "";
      const cands = index.get(`${prefName}::${s.ownerType}::${keyFn(s.name, prefName)}`);
      if (!cands || cands.length === 0) {
        continue;
      }
      const m = pickBest(cands, s, s.branchType === "closed");
      if (m) {
        usedIds.add(m.id);
        matched.set(s.schoolCode, m);
      }
    }
  }

  return matched;
}

export async function loadSchoolMetadataByCode(options?: {
  inputPath?: string;
  minkouPath?: string;
}): Promise<Map<string, SchoolMetadata>> {
  const inputPath = resolve(options?.inputPath ?? "data/schoolcode.json");
  const minkouPath = resolve(options?.minkouPath ?? "data/minkou-metadata.json");
  const dataset = JSON.parse(await readFile(inputPath, "utf8")) as SchoolCodeDataset;

  let minkouMap = new Map<string, MinkouRecord>();
  try {
    const minkouList = JSON.parse(await readFile(minkouPath, "utf8")) as Array<MinkouRecord>;
    minkouMap = matchMinkou(dataset.schools, minkouList);
  } catch {
    // minkou metadata is optional
  }

  const out = new Map<string, SchoolMetadata>();
  for (const s of dataset.schools) {
    const m = minkouMap.get(s.schoolCode);
    out.set(s.schoolCode.toUpperCase(), {
      ownerType: s.ownerType || m?.ownerType || "public",
      kana: m?.kana ?? "",
      municipality: m?.municipality ?? "",
      genderType: m?.genderType ?? "unknown",
      minkouId: m?.id ?? null,
      minkouUrl: m ? `https://www.minkou.jp/hischool/school/${m.id}/` : "",
    });
  }
  return out;
}

export async function buildSchoolcodeParquet(options?: {
  inputPath?: string;
  minkouPath?: string;
  outputPath?: string;
  force?: boolean;
}): Promise<{
  outputPath: string;
  count: number;
  minkouMatched: number;
  bytes: number;
  skipped: boolean;
}> {
  const inputPath = resolve(options?.inputPath ?? "data/schoolcode.json");
  const minkouPath = resolve(options?.minkouPath ?? "data/minkou-metadata.json");
  const outputPath = resolve(options?.outputPath ?? "public/schoolcode.parquet");

  let hasMinkou = false;
  let latestInputMtime = 0;
  try {
    const inStat = await stat(inputPath);
    latestInputMtime = inStat.mtimeMs;
  } catch {
    throw new Error(`Input not found: ${inputPath}`);
  }
  try {
    const scriptStat = await stat(fileURLToPath(import.meta.url));
    latestInputMtime = Math.max(latestInputMtime, scriptStat.mtimeMs);
  } catch {
    // ignore
  }
  try {
    const mStat = await stat(minkouPath);
    hasMinkou = true;
    latestInputMtime = Math.max(latestInputMtime, mStat.mtimeMs);
  } catch {
    hasMinkou = false;
  }

  if (!options?.force) {
    try {
      const outStat = await stat(outputPath);
      if (outStat.mtimeMs >= latestInputMtime && outStat.size > 0) {
        return { outputPath, count: 0, minkouMatched: 0, bytes: outStat.size, skipped: true };
      }
    } catch {
      // output does not exist yet
    }
  }

  const raw = await readFile(inputPath, "utf8");
  const dataset = JSON.parse(raw) as SchoolCodeDataset;
  const rows = dataset.schools;

  const minkouMap = hasMinkou
    ? matchMinkou(rows, JSON.parse(await readFile(minkouPath, "utf8")) as Array<MinkouRecord>)
    : new Map<string, MinkouRecord>();

  const buffer = parquetWriteBuffer({
    columnData: [
      { name: "schoolCode", data: rows.map((r) => r.schoolCode), type: "STRING" },
      { name: "schoolType", data: rows.map((r) => r.schoolType), type: "STRING" },
      { name: "prefectureCode", data: rows.map((r) => r.prefectureCode), type: "STRING" },
      { name: "prefecture", data: rows.map((r) => r.prefecture), type: "STRING" },
      { name: "ownerType", data: rows.map((r) => r.ownerType), type: "STRING" },
      { name: "branchType", data: rows.map((r) => r.branchType), type: "STRING" },
      { name: "name", data: rows.map((r) => r.name), type: "STRING" },
      { name: "address", data: rows.map((r) => r.address), type: "STRING" },
      { name: "postalCode", data: rows.map((r) => r.postalCode ?? ""), type: "STRING" },
      { name: "establishedAt", data: rows.map((r) => r.establishedAt ?? ""), type: "STRING" },
      { name: "abolishedAt", data: rows.map((r) => r.abolishedAt ?? ""), type: "STRING" },
      { name: "legacySurveyCode", data: rows.map((r) => r.legacySurveyCode ?? ""), type: "STRING" },
      { name: "migratedTo", data: rows.map((r) => r.migratedTo ?? ""), type: "STRING" },
      {
        name: "minkouId",
        data: rows.map((r) => {
          const m = minkouMap.get(r.schoolCode);
          return m ? String(m.id) : "";
        }),
        type: "STRING",
      },
      {
        name: "kana",
        data: rows.map((r) => minkouMap.get(r.schoolCode)?.kana ?? ""),
        type: "STRING",
      },
      {
        name: "municipality",
        data: rows.map((r) => minkouMap.get(r.schoolCode)?.municipality ?? ""),
        type: "STRING",
      },
      {
        name: "genderType",
        data: rows.map((r) => minkouMap.get(r.schoolCode)?.genderType ?? ""),
        type: "STRING",
      },
    ],
  });

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, new Uint8Array(buffer));

  return {
    outputPath,
    count: rows.length,
    minkouMatched: minkouMap.size,
    bytes: buffer.byteLength,
    skipped: false,
  };
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const result = await buildSchoolcodeParquet({ force: true });
  process.stdout.write(
    `Built ${result.outputPath} (${result.count} schools, minkouMatched=${result.minkouMatched}, ${(result.bytes / 1024).toFixed(1)} KB)\n`,
  );
}
