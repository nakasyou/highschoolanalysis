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
  const outDir = "data/taxonomy-discovery/uniform-bottomup";
  await mkdir(outDir, { recursive: true });

  const raw = await readFile("data/kousoku-rules.jsonl", "utf8");
  const uniformRe =
    /制服|服装|上衣|上着|ブレザー|詰襟|学生服|セーラー|スカート|スラックス|ズボン|シャツ|ブラウス|ネクタイ|リボン|ベスト|セーター|カーディガン|コート|マフラー|防寒|靴下|ソックス|ストッキング|タイツ|靴|ローファー|上履き|下着|肌着|インナー|ベルト|異装|衣替え|夏服|冬服/;
  const entries: Array<string> = [];

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const s = JSON.parse(line) as InputSchool;
    const segs = (s.text ?? "")
      .split(/[\n。]/)
      .map((x) => x.trim())
      .filter((x) => x.length >= 6 && uniformRe.test(x));
    for (const seg of segs) {
      entries.push(`[${s.code} ${s.schoolName}] ${seg.slice(0, 140)}`);
    }
  }

  process.stdout.write(`Extracted ${entries.length} real uniform-related lines across 1,732 schools\n`);

  const step = Math.max(1, Math.floor(entries.length / 1200));
  const sampled = entries.filter((_, i) => i % step === 0).slice(0, 1200);
  const shardCount = 8;
  const shardSize = Math.ceil(sampled.length / shardCount);

  const shardJobs = Array.from({ length: shardCount }, async (_, idx) => {
    const slice = sampled.slice(idx * shardSize, (idx + 1) * shardSize);
    const prompt = `あなたは高校校則データのボトムアップ分析者です。
以下は全国1,732校の校則本文から抽出した「制服・服装」に関する実際の条文の一部（シャード ${idx + 1}/${shardCount}、${slice.length}件）です。

先入観を持たず、この実データの中に**実際に現れる「制服・服装」の細分化パターン**をすべてボトムアップに発見し、JSONのみで出力してください。
定番だけでなく、細かい規定・珍しい規定・男女差や衣服連動規定・防寒制限・下着指定・着方/ボタン留め/名札/校章/異装届なども漏らさず拾い、必ず実在の学校名と逐語引用を付けてください。

出力形式（純粋なJSONのみ）:
{
  "patterns": [
    {
      "pattern_name": "発見したパターン名（日本語）",
      "group": "制服基本・選択制 | 上衣・シャツ・着方 | スカート・スラックス・ベルト | ネクタイ・リボン・校章名札 | 下着・インナー | 靴下・タイツ | 靴・上履き | 防寒着・ニット | 衣替え・季節 | 加工・着崩し・異装届 | その他",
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

  const synthPrompt = `以下は全国1,732校の制服・服装条文を8並列でボトムアップ分析した結果です。
重複を統合し、「制服・服装」に実際に現れる全パターン一覧と、Jev v3 (choice / noul) に追加・修正すべき具体的質問案を JSON のみで出力してください。

出力形式（純粋なJSONのみ）:
{
  "discovered_groups": [
    {
      "group": "グループ名",
      "patterns": [
        {
          "name": "具体的なパターン名",
          "prevalence": "多 | 中 | 少・レア",
          "example": "実在の引用例（学校名付き）"
        }
      ]
    }
  ],
  "missing_in_v3_candidates": [
    {
      "key": "snake_case",
      "type": "choice | noul",
      "instructions": "日本語質問文",
      "reason": "なぜ入れる価値があるか"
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
  process.stdout.write(`DONE! Saved uniform bottom-up synthesis to ${outDir}/merged.json\n`);
}

await main();
