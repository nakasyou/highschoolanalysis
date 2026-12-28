#!/usr/bin/env node
import { appendFile, readFile } from "node:fs/promises";
import process from "node:process";
import type { JevQuestion } from "./build-questions";

interface InputSchool {
  code: string;
  prefecture: string;
  schoolName: string;
  url?: string;
  text: string;
}

interface JevResponse {
  model?: string;
  answers?: Record<string, unknown>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

interface YamlQuestionsDoc {
  version: string;
  domains: Record<string, Record<string, JevQuestion>>;
}

function isYamlDoc(v: unknown): v is YamlQuestionsDoc {
  return Boolean(v && typeof v === "object" && "domains" in v);
}

function isInputSchool(v: unknown): v is InputSchool {
  return Boolean(v && typeof v === "object" && "code" in v && "schoolName" in v && "text" in v);
}

function isJevResponse(v: unknown): v is JevResponse {
  return Boolean(v && typeof v === "object");
}

export async function loadQuestionsV3(
  yamlPath = "scripts/jev-classify/questions-v3.yaml",
): Promise<Record<string, JevQuestion>> {
  const raw = await readFile(yamlPath, "utf8");
  const parsed: unknown = Bun.YAML.parse(raw);
  if (!isYamlDoc(parsed)) {
    throw new Error(`Invalid YAML at ${yamlPath}`);
  }
  const flat: Record<string, JevQuestion> = {};
  for (const [dom, qs] of Object.entries(parsed.domains)) {
    for (const [key, q] of Object.entries(qs)) {
      flat[`${dom}__${key}`] = q;
    }
  }
  return flat;
}

async function callJevWithRetry(params: {
  apiKey: string;
  state: string;
  questions: Record<string, JevQuestion>;
  retries: number;
}): Promise<JevResponse> {
  const safeState = params.state.length > 35_000 ? params.state.slice(0, 35_000) : params.state;
  let lastErr: unknown;
  for (let attempt = 0; attempt < params.retries; attempt++) {
    try {
      const res = await fetch("https://api.typesafe.ai/v1/systemone", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "jev-latest",
          state: safeState,
          questions: params.questions,
        }),
      });
      const bodyText = await res.text();
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
        if (attempt + 1 < params.retries) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 1500 * (attempt + 1));
          });
          continue;
        }
        throw lastErr;
      }
      const parsed: unknown = JSON.parse(bodyText);
      if (!isJevResponse(parsed)) {
        throw new Error("Invalid Jev JSON response");
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (attempt + 1 < params.retries) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 1000 * (attempt + 1));
        });
      }
    }
  }
  throw new Error(String(lastErr));
}

async function main() {
  const apiKey = process.env.TYPESAFE_API_KEY;
  if (!apiKey) {
    throw new Error("TYPESAFE_API_KEY is required");
  }

  const inputPath = "raw-data/kousoku-rules.jsonl";
  const outPath = "raw-data/jev-v3-all-1732.jsonl";
  const errPath = `${outPath}.errors.jsonl`;
  const concurrency = Number(process.env.JEV_CONCURRENCY ?? "16");
  const retries = 4;

  const questions = await loadQuestionsV3();
  const qCount = Object.keys(questions).length;

  const doneCodes = new Set<string>();
  try {
    const existing = await readFile(outPath, "utf8");
    for (const line of existing.split("\n")) {
      if (!line.trim()) continue;
      const parsed: unknown = JSON.parse(line);
      if (parsed && typeof parsed === "object" && "schoolCode" in parsed) {
        doneCodes.add(String(parsed.schoolCode));
      }
    }
  } catch {
    // fresh run
  }

  const rawInput = await readFile(inputPath, "utf8");
  const schools: Array<InputSchool> = [];
  for (const line of rawInput.split("\n")) {
    if (!line.trim()) continue;
    const parsed: unknown = JSON.parse(line);
    if (isInputSchool(parsed) && !doneCodes.has(parsed.code)) {
      schools.push(parsed);
    }
  }

  process.stdout.write(
    `Loaded ${schools.length} schools to classify (${doneCodes.size} already done) | v3 questions=${qCount} | concurrency=${concurrency}\n`,
  );

  let cursor = 0;
  let ok = 0;
  let failed = 0;
  let totalInTok = 0;
  let totalOutTok = 0;
  const tStart = Date.now();

  const workers = Array.from({ length: Math.min(concurrency, schools.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= schools.length) return;
      const s = schools[idx];
      if (!s) return;
      try {
        if (!s.text || s.text.trim().length < 20) {
          const rec = {
            schoolCode: s.code,
            prefecture: s.prefecture,
            schoolName: s.schoolName,
            url: s.url ?? "",
            textLength: s.text?.length ?? 0,
            empty: true,
            model: "jev-skipped-empty",
            answers: {},
            usage: { input_tokens: 0, output_tokens: 0 },
          };
          await appendFile(outPath, `${JSON.stringify(rec)}\n`, "utf8");
          ok++;
          continue;
        }
        const resp = await callJevWithRetry({ apiKey, state: s.text, questions, retries });
        const inTok = resp.usage?.input_tokens ?? 0;
        const outTok = resp.usage?.output_tokens ?? 0;
        totalInTok += inTok;
        totalOutTok += outTok;
        const rec = {
          schoolCode: s.code,
          prefecture: s.prefecture,
          schoolName: s.schoolName,
          url: s.url ?? "",
          textLength: s.text.length,
          empty: false,
          model: resp.model ?? "jev-latest",
          answers: resp.answers ?? {},
          usage: { input_tokens: inTok, output_tokens: outTok },
        };
        await appendFile(outPath, `${JSON.stringify(rec)}\n`, "utf8");
        ok++;
        if (ok % 200 === 0 || ok + failed === schools.length) {
          const sec = ((Date.now() - tStart) / 1000).toFixed(1);
          const cost = ((totalInTok / 1_000_000) * 0.042).toFixed(3);
          process.stdout.write(
            `[${ok + failed}/${schools.length}] ok=${ok} failed=${failed} | inTok=${totalInTok.toLocaleString()} (~$${cost}) | ${sec}s\n`,
          );
        }
      } catch (err) {
        failed++;
        await appendFile(
          errPath,
          `${JSON.stringify({ schoolCode: s.code, schoolName: s.schoolName, error: String(err) })}\n`,
          "utf8",
        );
        process.stdout.write(`[FAIL] ${s.code} ${s.schoolName}: ${String(err).slice(0, 120)}\n`);
      }
    }
  });

  await Promise.all(workers);
  const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
  const estCost = ((totalInTok / 1_000_000) * 0.042).toFixed(3);
  process.stdout.write(
    `\nDONE v3! ok=${ok}, failed=${failed}, total=${doneCodes.size + ok} | input_tokens=${totalInTok.toLocaleString()}, output_tokens=${totalOutTok.toLocaleString()} | estCost=$${estCost} | ${totalSec}s\n`,
  );
}

await main();
