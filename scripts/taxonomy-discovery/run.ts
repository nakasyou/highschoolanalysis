#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import type { LrmlV2ExtractionRecord, LrmlV2Rule } from "../extract-rules-v2/types";

const TARGET_DOMAINS = [
  "服装",
  "届出・手続き",
  "その他",
  "通学・交通",
  "指導・懲戒",
  "校内生活",
  "頭髪",
  "校外生活",
  "アルバイト",
  "免許・車両",
  "持ち物・スマホ",
  "装飾品・化粧・学習・施設・保健",
] as const;

const MERGED_OTHER_DOMAINS = new Set([
  "装飾品・化粧",
  "学習・考査",
  "施設・美化",
  "保健・衛生",
  "交際・SNS",
  "部活動",
]);

function bucketDomain(dom: string | undefined): string {
  if (!dom) {
    return "その他";
  }
  if (MERGED_OTHER_DOMAINS.has(dom)) {
    return "装飾品・化粧・学習・施設・保健";
  }
  if ((TARGET_DOMAINS as ReadonlyArray<string>).includes(dom)) {
    return dom;
  }
  return "その他";
}

function ruleSig(r: LrmlV2Rule): string {
  const kind = r.k === "C" ? "C" : (r.d ?? "O");
  const pred = r.then[0] ?? "";
  const obj = r.then.slice(2, 4).join(":");
  return `${kind}|${pred}|${obj}`;
}

interface DomainStats {
  domain: string;
  ruleCount: number;
  schoolCount: number;
  topSignatures: Array<{ sig: string; count: number; schools: number; sampleQ: string }>;
  samples: Array<{
    school: string;
    k?: string;
    d?: string;
    if?: Array<Array<string>>;
    then: Array<string>;
    ex?: Array<Array<string>>;
    pen?: unknown;
    sig?: Array<string>;
    q: string;
  }>;
}

const SYSTEM_PROMPT = `あなたは日本の高校校則データ（LegalRuleML 1階述語形式、全国1,732校・32万ルール）を分析し、
将来の機械分類・クラスタリング基盤「Jev」で扱いやすい**細分化タクソノミー（分類体系）**を設計する専門家です。

## Jev で分類しやすい構造の要件
1. **分類軸（axes）**: 同じトピックについて学校間で比較できる離散的な軸（enum / boolean / ordinal）。
   - 例（持ち物・スマホ）:
     - axis: \`carry_in_policy\` → values: \`["prohibited", "permission_required", "permitted_with_restrictions", "permitted_freely"]\`
     - axis: \`in_school_use_policy\` → values: \`["power_off_required", "locker_or_bag_storage", "prohibited_during_class", "permitted_in_designated_area"]\`
     - axis: \`confiscation_policy\` → values: \`["none", "same_day_return", "fixed_days_or_guardian_pickup"]\`
   - 例（服装）:
     - axis: \`skirt_length_rule\` → values: \`["knee_length_fixed", "below_knee", "cm_specified", "alteration_prohibited", "no_rule"]\`
     - axis: \`slacks_choice_for_female\` → values: \`["permitted_freely", "permission_required", "not_mentioned"]\`
2. **細分化ルールパターン（subtypes）**: 実際の校則条文がどの具体的なパターンに落ちるか（1ドメインあたり 12〜25 個）。
   - 各 subtype は \`id\` (snake_case), \`label_ja\`（例:「スマホ持ち込み禁止」「スマホ校内電源オフ義務」「スカート丈の加工禁止」）, \`deontic\` (\`O\`/\`F\`/\`P\`/\`C\`/\`G\`), \`axis_id\`, \`axis_value\`, \`jev_features\`（Jevで特徴量化・ルールベース/埋め込み分類に使える述語・条件・日本語キーワード）, \`examples\`（入力データ内の実在する \`q\` を1〜2件）, \`black_kousoku_axis\`（該当すれば \`gender_gap\` / \`body_privacy\` / \`freedom_restriction\` / \`heavy_sanction\` / \`vague_ground\` / \`none\`）を持つ。
3. **出力形式**: 必ず純粋な JSON オブジェクト1個のみを出力すること（Markdownコードフェンスや説明文は一切不要）。

JSONスキーマ:
{
  "domain": "ドメイン名",
  "summary": "このドメインの校則の全体構造（2〜3文）",
  "axes": [
    {
      "id": "snake_case",
      "label_ja": "軸の日本語名",
      "type": "enum | boolean | numeric_range | multi_label",
      "values": ["val1", "val2"],
      "description": "比較・クラスタリングでの意味"
    }
  ],
  "subtypes": [
    {
      "id": "snake_case",
      "label_ja": "細分化パターン名",
      "deontic": "O | F | P | C | G",
      "axis_id": "対応するaxes.id",
      "axis_value": "対応するvaluesの値",
      "jev_features": {
        "predicates": ["then述語"],
        "conditions": ["if述語"],
        "keywords_ja": ["日本語キーワード"]
      },
      "black_kousoku_axis": "gender_gap | body_privacy | freedom_restriction | heavy_sanction | vague_ground | none",
      "examples": ["入力にある実在の引用q"]
    }
  ],
  "sub_domains_to_split": ["もしこのドメインをさらに分割すべきならサブドメイン名（特に『その他』等）"]
}`;

function callCodex(prompt: string, outPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "codex",
      [
        "exec",
        "-m",
        "gpt-6-luna",
        "-c",
        'model_reasoning_effort="low"',
        "--skip-git-repo-check",
        "-o",
        outPath,
        "-",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("close", async (code) => {
      if (code !== 0) {
        reject(new Error(`codex exited ${code}: ${stderr.slice(-200)}`));
        return;
      }
      try {
        const text = await readFile(outPath, "utf8");
        resolve(text);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

async function main() {
  const outDir = "data/taxonomy-discovery";
  await mkdir(join(outDir, "inputs"), { recursive: true });
  await mkdir(join(outDir, "outputs"), { recursive: true });

  const raw = await readFile("data/lrml-v2-all-1732.jsonl", "utf8");
  const records: Array<LrmlV2ExtractionRecord> = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) {
      continue;
    }
    records.push(JSON.parse(line) as LrmlV2ExtractionRecord);
  }

  const domRuleCount = new Map<string, number>();
  const domSchools = new Map<string, Set<string>>();
  const domSigs = new Map<
    string,
    Map<string, { count: number; schools: Set<string>; sampleQ: string }>
  >();
  const domSamples = new Map<string, DomainStats["samples"]>();

  for (const rec of records) {
    for (const r of rec.doc.r) {
      const b = bucketDomain(r.dom);
      domRuleCount.set(b, (domRuleCount.get(b) ?? 0) + 1);
      let sc = domSchools.get(b);
      if (!sc) {
        sc = new Set();
        domSchools.set(b, sc);
      }
      sc.add(rec.schoolCode);

      let sigMap = domSigs.get(b);
      if (!sigMap) {
        sigMap = new Map();
        domSigs.set(b, sigMap);
      }
      const sKey = ruleSig(r);
      let entry = sigMap.get(sKey);
      if (!entry) {
        entry = { count: 0, schools: new Set(), sampleQ: r.q.slice(0, 80) };
        sigMap.set(sKey, entry);
      }
      entry.count++;
      entry.schools.add(rec.schoolCode);

      let smp = domSamples.get(b);
      if (!smp) {
        smp = [];
        domSamples.set(b, smp);
      }
      // Deterministic stratified reservoir: collect up to 120 diverse samples per domain
      if (smp.length < 120 && (entry.count === 1 || entry.count === 5 || entry.count === 30)) {
        smp.push({
          school: rec.schoolName,
          k: r.k,
          d: r.d,
          if: r.if?.slice(0, 3),
          then: r.then,
          ex: r.ex?.slice(0, 2),
          pen: r.pen,
          sig: r.sig,
          q: r.q.slice(0, 120),
        });
      }
    }
  }

  const jobs = TARGET_DOMAINS.map(async (domain) => {
    const sigMap = domSigs.get(domain) ?? new Map();
    const topSignatures = [...sigMap.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 70)
      .map(([sig, v]) => ({
        sig,
        count: v.count,
        schools: v.schools.size,
        sampleQ: v.sampleQ,
      }));
    const stats: DomainStats = {
      domain,
      ruleCount: domRuleCount.get(domain) ?? 0,
      schoolCount: domSchools.get(domain)?.size ?? 0,
      topSignatures,
      samples: (domSamples.get(domain) ?? []).slice(0, 100),
    };
    const safeName = domain.replaceAll(/[・／/]/g, "_");
    await writeFile(join(outDir, "inputs", `${safeName}.json`), JSON.stringify(stats, null, 2));

    const userPrompt = `${SYSTEM_PROMPT}

## 分析対象ドメイン: ${domain}
- 総ルール数: ${stats.ruleCount}
- 該当校数: ${stats.schoolCount} / 1,701校

### 頻出 (種別|述語|対象) シグネチャ Top 70
${stats.topSignatures.map((x) => `- ${x.sig} (${x.count}件 / ${x.schools}校) 例: 「${x.sampleQ}」`).join("\n")}

### 多様な実例サンプル (${stats.samples.length}件)
${stats.samples.map((s) => `- [${s.k === "C" ? "C" : (s.d ?? "O")}] then=${JSON.stringify(s.then)}${s.if?.length ? ` if=${JSON.stringify(s.if)}` : ""}${s.pen ? ` pen=${JSON.stringify(s.pen)}` : ""}${s.sig?.length ? ` sig=${JSON.stringify(s.sig)}` : ""} | 「${s.q}」`).join("\n")}

上記の実データに基づき、Jevで分類・クラスタリングしやすいタクソノミー JSON を出力してください。`;

    const rawOutPath = join(outDir, "outputs", `${safeName}.raw.txt`);
    const t0 = Date.now();
    const text = await callCodex(userPrompt, rawOutPath);
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    const parsed = JSON.parse(text.slice(start, end + 1));
    await writeFile(join(outDir, "outputs", `${safeName}.json`), JSON.stringify(parsed, null, 2));
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    process.stdout.write(
      `[OK] ${domain} | axes=${parsed.axes?.length ?? 0} subtypes=${parsed.subtypes?.length ?? 0} (${sec}s)\n`,
    );
    return parsed;
  });

  const results = await Promise.all(jobs);
  await writeFile(join(outDir, "taxonomy-v1.json"), JSON.stringify(results, null, 2));
  process.stdout.write(
    `\nDONE! Saved ${results.length} domain taxonomies to ${outDir}/taxonomy-v1.json\n`,
  );
}

await main();
