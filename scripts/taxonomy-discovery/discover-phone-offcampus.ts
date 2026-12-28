#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

interface InputSchool {
  code: string;
  schoolName: string;
  text: string;
}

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
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`codex exited ${code}: ${stderr.slice(-200)}`));
        return;
      }
      readFile(outPath, "utf8").then(resolve, reject);
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

async function main() {
  const outDir = "data/taxonomy-discovery/phone-offcampus";
  await mkdir(outDir, { recursive: true });

  const raw = await readFile("data/kousoku-rules.jsonl", "utf8");
  const phoneRe = /携帯|スマホ|スマートフォン|通信機器|情報端末|電子機器/;
  const entries: Array<string> = [];

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const s = JSON.parse(line) as InputSchool;
    const segs = (s.text ?? "")
      .split(/[\n。]/)
      .map((x) => x.trim())
      .filter((x) => x.length >= 6 && phoneRe.test(x));
    for (const seg of segs) {
      entries.push(`[${s.code} ${s.schoolName}] ${seg.slice(0, 140)}`);
    }
  }

  process.stdout.write(`Extracted ${entries.length} real phone-related lines across 1,732 schools\n`);

  // Sample up to 1,200 diverse lines evenly across all 1,732 schools into 8 parallel shards
  const step = Math.max(1, Math.floor(entries.length / 1200));
  const sampled = entries.filter((_, i) => i % step === 0).slice(0, 1200);
  const shardCount = 8;
  const shardSize = Math.ceil(sampled.length / shardCount);

  const shardJobs = Array.from({ length: shardCount }, async (_, idx) => {
    const slice = sampled.slice(idx * shardSize, (idx + 1) * shardSize);
    const prompt = `あなたは高校校則データのボトムアップ分析者です。
以下は全国1,732校の校則本文から抽出した「スマホ・携帯電話・通信機器」に関する実際の条文の一部（シャード ${idx + 1}/${shardCount}、${slice.length}件）です。

先入観を持たず、この実データの中に**実際に現れる「校外・登下校・家庭・SNS・ネット・公共の場」でのスマホ利用ルール**（校内持ち込み・校内電源オフ以外の、校外・通学・私生活・ネット上のルール）をすべてボトムアップに発見し、JSONで出力してください。
珍しいパターン・意外なパターンも漏らさず拾い、必ず実在の学校名と逐語引用を付けてください。

出力形式（純粋なJSONのみ）:
{
  "patterns": [
    {
      "pattern_name": "発見したパターン名（日本語）",
      "category": "登下校・通学 | 公共交通 | 校外・公共の場 | 家庭・夜間・時間制限 | SNS・ネット・撮影 | フィルタリング・契約・保護者管理 | その他",
      "count_in_shard": 3,
      "examples": ["[学校名] 実在の逐語引用"]
    }
  ]
}

実データ:
${slice.join("\n")}`;

    const outPath = join(outDir, `shard-${idx + 1}.raw.txt`);
    const text = await callCodex(prompt, outPath);
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    await writeFile(join(outDir, `shard-${idx + 1}.json`), JSON.stringify(parsed, null, 2));
    process.stdout.write(`[OK] shard ${idx + 1}/${shardCount} (${slice.length} lines)\n`);
    return parsed;
  });

  const shards = await Promise.all(shardJobs);

  // Final synthesizer luna pass to merge & deduplicate all 8 shards into clean Jev-ready taxonomy
  const synthPrompt = `以下は全国1,732校のスマホ関連条文を8並列でボトムアップ分析した結果です。
重複を統合し、「校外・登下校・家庭・SNS・ネット」におけるスマホ校則の**実データに基づく全パターン一覧**と、**Jev で分類しやすい質問軸 (axes) の提案**を JSON で出力してください。

出力形式（純粋なJSONのみ）:
{
  "discovered_categories": [
    {
      "category": "カテゴリ名",
      "patterns": [
        {
          "name": "具体的なパターン名",
          "approx_prevalence": "多い | 中程度 | 少数・レア",
          "example": "実在の引用例（学校名付き）"
        }
      ]
    }
  ],
  "proposed_jev_axes": [
    {
      "id": "snake_case",
      "label_ja": "軸の日本語名",
      "type": "choice | noul",
      "options_ja": ["選択肢1", "選択肢2"]
    }
  ]
}

8シャードの結果:
${JSON.stringify(shards)}`;

  const finalRaw = await callCodex(synthPrompt, join(outDir, "merged.raw.txt"));
  const s = finalRaw.indexOf("{");
  const e = finalRaw.lastIndexOf("}");
  const merged: unknown = JSON.parse(finalRaw.slice(s, e + 1));
  await writeFile(join(outDir, "merged.json"), JSON.stringify(merged, null, 2));
  process.stdout.write(`DONE! Saved bottom-up synthesis to ${outDir}/merged.json\n`);
}

await main();
