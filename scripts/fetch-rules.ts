#!/usr/bin/env node
/**
 * 校則データ取得 CLI (ローカル/バッチ実行用)。
 *
 * kousoku.org から取得:
 *   node scripts/fetch-rules.ts kousoku https://www.kousoku.org/saitama/d111210000469/
 *   node scripts/fetch-rules.ts kousoku --prefecture saitama --limit 5
 *
 * minkou.jp から取得:
 *   node scripts/fetch-rules.ts minkou 4017 --max-pages 2
 */
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
import { KousokuOrgClient } from "../src/lib/scrapers/kousoku-org";
import { getMinkouSchoolInfo, getMinkouSchoolReviews } from "../src/lib/scrapers/minkou";

const [command, ...args] = process.argv.slice(2);

async function runKousoku() {
  let out = "output/kousoku.jsonl";
  let prefecture: string | undefined;
  let limit = 10;
  const urls: Array<string> = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--out") {
      out = args[++i] ?? out;
    } else if (arg === "--prefecture") {
      prefecture = args[++i];
    } else if (arg === "--limit") {
      limit = Number.parseInt(args[++i] ?? "10", 10) || 10;
    } else if (arg?.startsWith("http")) {
      urls.push(arg);
    }
  }

  const client = new KousokuOrgClient();
  await mkdir(dirname(out), { recursive: true });

  const targets =
    urls.length > 0
      ? urls.map((url) => ({ url }))
      : (await client.listSchools())
          .filter((entry) => !prefecture || entry.prefecture === prefecture)
          .slice(0, limit);

  let count = 0;
  for (const target of targets) {
    const rules = await client.getSchool(target.url);
    await appendFile(out, `${JSON.stringify(rules)}\n`);
    count += 1;
    process.stdout.write(
      `[${count}] ${rules.prefectureName ?? rules.prefecture} ${rules.schoolName} (${rules.code})\n`,
    );
  }
  process.stdout.write(`done: ${count} schools -> ${out}\n`);
}

async function runMinkou() {
  let out = "output/minkou-reviews.jsonl";
  let maxPages = 2;
  const ids: Array<number> = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--out") {
      out = args[++i] ?? out;
    } else if (arg === "--max-pages") {
      maxPages = Number.parseInt(args[++i] ?? "2", 10) || 2;
    } else {
      const id = Number.parseInt(arg ?? "", 10);
      if (!Number.isNaN(id)) {
        ids.push(id);
      }
    }
  }

  if (ids.length === 0) {
    process.stderr.write(
      "Usage: node scripts/fetch-rules.ts minkou [--out file] [--max-pages N] <schoolId...>\n",
    );
    process.exit(1);
  }

  await mkdir(dirname(out), { recursive: true });
  for (const id of ids) {
    const [info, reviews] = await Promise.all([
      getMinkouSchoolInfo(id),
      getMinkouSchoolReviews(id, {
        maxPages,
        sessionCookie: process.env.MINKOU_SESSION_COOKIE,
      }),
    ]);
    await appendFile(out, `${JSON.stringify({ info, reviews })}\n`);
    process.stdout.write(`[${id}] ${info.name}: ${reviews.length} reviews -> ${out}\n`);
  }
}

if (command === "kousoku") {
  await runKousoku();
} else if (command === "minkou") {
  await runMinkou();
} else {
  process.stderr.write(
    "Usage:\n  node scripts/fetch-rules.ts kousoku [url | --prefecture slug --limit N]\n  node scripts/fetch-rules.ts minkou <schoolId...>\n",
  );
  process.exit(1);
}
