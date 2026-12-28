#!/usr/bin/env bun
/**
 * 文部科学省「学校コード一覧」CSV (Shift_JIS) から
 * 高等学校 (D1) / 中等教育学校 (D2) 等を抽出し、data/schoolcode.json を生成する。
 *
 * 使い方:
 *   bun run scripts/build-schoolcode.ts <csv1> [csv2 ...] [--out data/schoolcode.json] [--types D1,D2] [--exclude-closed]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { PREFECTURES } from "../src/lib/prefectures";

export interface MextSchoolRecord {
  schoolCode: string;
  schoolType: string;
  prefectureCode: string;
  prefecture: string;
  ownerType: "national" | "public" | "private" | "unknown";
  branchType: "main" | "branch" | "closed" | "unknown";
  name: string;
  address: string;
  postalCode: string | null;
  establishedAt: string | null;
  abolishedAt: string | null;
  legacySurveyCode: string | null;
  migratedTo: string | null;
}

export interface SchoolCodeDataset {
  source: "mext-school-code";
  updatedAt: string | null;
  types: Array<string>;
  excludeClosed: boolean;
  count: number;
  activeCount: number;
  closedCount: number;
  schools: Array<MextSchoolRecord>;
}

/**
 * RFC 4180 準拠の簡易 CSV パーサ (セル内改行・ダブルクォート対応)
 */
function parseCsv(text: string): Array<Array<string>> {
  const rows: Array<Array<string>> = [];
  let row: Array<string> = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function decodeCsvBuffer(buf: Uint8Array): string {
  // UTF-8 BOM または UTF-8 として妥当かつ日本語ヘッダを含む場合は UTF-8 を使用
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  if (utf8.includes("学校コード")) {
    return utf8.replace(/^\uFEFF/, "");
  }
  return new TextDecoder("shift_jis").decode(buf);
}

function normalizeUpdatedAt(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // MM/DD/YYYY -> YYYY-MM-DD
  const mdy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    return `${mdy[3]}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
  }
  // YYYY/MM/DD or YYYY-MM-DD
  const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  }
  return trimmed;
}

function parseCodeAndLabel(raw: string): { code: string; label: string } {
  const m = raw.trim().match(/^([A-Za-z0-9]+)\((.+)\)$/);
  if (m) {
    return { code: m[1] ?? "", label: m[2] ?? "" };
  }
  return { code: raw.trim(), label: raw.trim() };
}

function mapOwnerType(raw: string): MextSchoolRecord["ownerType"] {
  const code = parseCodeAndLabel(raw).code;
  if (code === "1") return "national";
  if (code === "2") return "public";
  if (code === "3") return "private";
  return "unknown";
}

function mapBranchType(raw: string): MextSchoolRecord["branchType"] {
  const code = parseCodeAndLabel(raw).code;
  if (code === "1") return "main";
  if (code === "2") return "branch";
  if (code === "9") return "closed";
  return "unknown";
}

function cleanOptional(raw: string | undefined): string | null {
  const v = raw?.trim() ?? "";
  return v.length > 0 ? v : null;
}

function parseArgs(argv: Array<string>) {
  const inputs: Array<string> = [];
  let out = "data/schoolcode.json";
  let types = ["D1", "D2"];
  let excludeClosed = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out") {
      out = argv[++i] ?? out;
    } else if (arg === "--types") {
      const val = argv[++i] ?? "";
      types = val
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
    } else if (arg === "--exclude-closed") {
      excludeClosed = true;
    } else if (arg && !arg.startsWith("-")) {
      inputs.push(arg);
    }
  }

  return { inputs, out, types, excludeClosed };
}

async function main() {
  const { inputs, out, types, excludeClosed } = parseArgs(process.argv.slice(2));
  if (inputs.length === 0) {
    process.stderr.write(
      "Usage: bun run scripts/build-schoolcode.ts <csv1> [csv2 ...] [--out data/schoolcode.json] [--types D1,D2] [--exclude-closed]\n",
    );
    process.exit(1);
  }

  const typeSet = new Set(types);
  const byCode = new Map<string, MextSchoolRecord>();
  let updatedAt: string | null = null;

  for (const inputPath of inputs) {
    const buf = await readFile(resolve(inputPath));
    const text = decodeCsvBuffer(buf);
    const rows = parseCsv(text);

    for (const row of rows) {
      if (row[0]?.includes("学校コード一覧")) {
        const idx = row.findIndex((cell) => cell.includes("更新日"));
        if (idx >= 0) {
          updatedAt = normalizeUpdatedAt(row[idx + 1]) ?? updatedAt;
        }
        continue;
      }

      const schoolCode = row[0]?.trim().toUpperCase() ?? "";
      if (!/^[A-Z]\d{12}$/.test(schoolCode)) {
        continue;
      }

      const { code: schoolType } = parseCodeAndLabel(row[1] ?? "");
      if (!typeSet.has(schoolType.toUpperCase())) {
        continue;
      }

      const prefParsed = parseCodeAndLabel(row[2] ?? "");
      const prefNum = Number.parseInt(prefParsed.code, 10);
      const prefEntry = prefNum >= 1 && prefNum <= PREFECTURES.length ? PREFECTURES[prefNum - 1] : undefined;

      const ownerType = mapOwnerType(row[3] ?? "");
      const branchType = mapBranchType(row[4] ?? "");
      const abolishedAt = cleanOptional(row[9]);
      const isClosed = branchType === "closed" || abolishedAt !== null;

      if (excludeClosed && isClosed) {
        continue;
      }

      byCode.set(schoolCode, {
        schoolCode,
        schoolType: schoolType.toUpperCase(),
        prefectureCode: prefParsed.code.padStart(2, "0"),
        prefecture: prefEntry?.slug ?? "unknown",
        ownerType,
        branchType,
        name: (row[5] ?? "").trim(),
        address: (row[6] ?? "").trim(),
        postalCode: cleanOptional(row[7]),
        establishedAt: cleanOptional(row[8]),
        abolishedAt,
        legacySurveyCode: cleanOptional(row[10]),
        migratedTo: cleanOptional(row[11]),
      });
    }
  }

  const schools = [...byCode.values()].sort((a, b) => a.schoolCode.localeCompare(b.schoolCode));
  const closedCount = schools.filter((s) => s.branchType === "closed" || s.abolishedAt !== null).length;

  const dataset: SchoolCodeDataset = {
    source: "mext-school-code",
    updatedAt,
    types,
    excludeClosed,
    count: schools.length,
    activeCount: schools.length - closedCount,
    closedCount,
    schools,
  };

  const outPath = resolve(out);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(dataset, null, 2)}\n`, "utf8");

  process.stdout.write(
    `Generated ${out} (${dataset.count} schools: active=${dataset.activeCount}, closed=${dataset.closedCount}, updatedAt=${dataset.updatedAt})\n`,
  );
}

await main();
