import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parquetWriteBuffer } from "hyparquet-writer";
import { PREFECTURES } from "../src/lib/prefectures";
import type { SchoolCodeDataset } from "./build-schoolcode";

interface MinkouRecord {
  id: number;
  name: string;
  kana?: string | null;
  prefecture: string;
  municipality?: string | null;
  ownerType?: string | null;
  genderType?: string | null;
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

function normName(s: string): string {
  const normalized = s.normalize("NFKC").replace(/[\s・･‐‑‒–—―\-()（）「」『』]/g, "");
  return [...normalized].map((ch) => VARIANT_MAP[ch] ?? ch).join("");
}

function stripPublicPrefix(name: string, prefName: string): string {
  let s = normName(name);
  const prefStem = prefName.replace(/[都府県]$/, "");
  for (const p of [`${prefName}立`, `${prefStem}立`, prefName]) {
    if (s.startsWith(p) && s.length > p.length + 2) {
      s = s.slice(p.length);
      break;
    }
  }
  return s.replace(/^.+?[市区町村]立/, "");
}

function matchMinkou(
  schools: SchoolCodeDataset["schools"],
  minkouList: Array<MinkouRecord>,
): Map<string, MinkouRecord> {
  const prefNameBySlug = new Map<string, string>(PREFECTURES.map((p) => [p.slug, p.name]));
  const byPrefName = new Map<string, Array<MinkouRecord>>();
  const byPrefStripped = new Map<string, Array<MinkouRecord>>();

  for (const m of minkouList) {
    const k1 = `${m.prefecture}::${normName(m.name)}`;
    const list1 = byPrefName.get(k1) ?? [];
    list1.push(m);
    byPrefName.set(k1, list1);

    const k2 = `${m.prefecture}::${stripPublicPrefix(m.name, m.prefecture)}`;
    const list2 = byPrefStripped.get(k2) ?? [];
    list2.push(m);
    byPrefStripped.set(k2, list2);
  }

  const matched = new Map<string, MinkouRecord>();
  const usedIds = new Set<number>();

  function pickBest(cands: Array<MinkouRecord>, address: string, ownerType: string): MinkouRecord {
    const unused = cands.filter((c) => !usedIds.has(c.id));
    const pool = unused.length > 0 ? unused : cands;
    if (pool.length === 1) return pool[0]!;
    const byMuni = pool.filter((c) => c.municipality && address.includes(c.municipality));
    if (byMuni.length === 1) return byMuni[0]!;
    const byOwner = (byMuni.length > 0 ? byMuni : pool).filter((c) => c.ownerType === ownerType);
    return byOwner[0] ?? pool[0]!;
  }

  // 現役校を優先してマッチング
  const ordered = [...schools].sort(
    (a, b) => (a.branchType === "closed" ? 1 : 0) - (b.branchType === "closed" ? 1 : 0),
  );

  for (const s of ordered) {
    const prefName = prefNameBySlug.get(s.prefecture) ?? "";
    const exact = byPrefName.get(`${prefName}::${normName(s.name)}`);
    if (exact && exact.length > 0) {
      const m = pickBest(exact, s.address, s.ownerType);
      usedIds.add(m.id);
      matched.set(s.schoolCode, m);
      continue;
    }
    const stripped = byPrefStripped.get(`${prefName}::${stripPublicPrefix(s.name, prefName)}`);
    if (stripped && stripped.length > 0) {
      const m = pickBest(stripped, s.address, s.ownerType);
      usedIds.add(m.id);
      matched.set(s.schoolCode, m);
    }
  }

  return matched;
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
