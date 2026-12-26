#!/usr/bin/env node
/**
 * OpenCode (opencode serve) + Muse Ember 並列校則抽出ランナー。
 *
 * 使い方:
 *   node scripts/extract-rules/run.ts \
 *     --input data/pilot/kousoku-pilot-15.jsonl \
 *     --out data/pilot/extracted-pilot-15.jsonl \
 *     --concurrency 8 \
 *     --model opencode-go/muse-ember-1.1 \
 *     --variant low
 *
 * 特徴:
 * - opencode serve を自動起動（または --server で既存サーバに接続）し、
 *   /api/experimental/generate/text へ並列リクエストを実行
 * - セクション境界を保ったチャンク分割で長文校則の抜け漏れを防止
 * - 全要素の quote を原文に対して機械検証し、カバレッジを計測
 * - カバレッジ不足行に対する 1 回限りの補完パス (--no-supplement で無効化可)
 * - 完了済み schoolCode をスキップする JSONL チェックポイント再開対応
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import process from "node:process";
import { z } from "zod";
import { buildSchoolChunks } from "./chunker";
import { buildCoverageSupplementPrompt, buildExtractionPrompt } from "./prompt";
import type { InputSchoolRecord, RawRuleAtom, SchoolExtractionRecord } from "./types";
import { verifyAndMeasureSchool } from "./verify";

const SCHEMA_VERSION = "0.2.0";

const VALID_RULE_TYPES = new Set([
  "prohibition",
  "obligation",
  "permission",
  "conditional_permission",
  "guideline",
  "sanction",
  "procedure",
  "definition",
]);

const VALID_TARGET_GENDERS = new Set(["all", "male", "female", "gender_asymmetric"]);

function normalizeRuleType(raw: unknown): string {
  if (typeof raw !== "string") {
    return "guideline";
  }
  const s = raw.trim();
  if (VALID_RULE_TYPES.has(s)) {
    return s;
  }
  if (/禁止|不可/.test(s)) {
    return "prohibition";
  }
  if (/条件|許可制|届出制/.test(s)) {
    return "conditional_permission";
  }
  if (/許可|自由/.test(s)) {
    return "permission";
  }
  if (/義務|着用|指定|強制/.test(s)) {
    return "obligation";
  }
  if (/制裁|懲戒|指導|罰|没収|取消/.test(s)) {
    return "sanction";
  }
  if (/手続|届出|申請|検査/.test(s)) {
    return "procedure";
  }
  if (/定義|期間|区分|方針/.test(s)) {
    return "definition";
  }
  return "guideline";
}

function normalizeTargetGender(raw: unknown): string {
  if (typeof raw !== "string") {
    return "all";
  }
  const s = raw.trim();
  if (VALID_TARGET_GENDERS.has(s)) {
    return s;
  }
  if (/男/.test(s) && /女/.test(s)) {
    return "gender_asymmetric";
  }
  if (/男/.test(s)) {
    return "male";
  }
  if (/女/.test(s)) {
    return "female";
  }
  return "all";
}

function normalizeRightsSignal(raw: string): string {
  const s = raw.trim();
  if (s === "gender_asymmetric") {
    return "男女別規定";
  }
  return s;
}

interface CliConfig {
  input: string;
  out: string;
  concurrency: number;
  maxChunkChars: number;
  providerID: string;
  modelID: string;
  variant: string;
  limit: number;
  port: number;
  serverUrl: string | null;
  serverPassword: string | null;
  supplement: boolean;
  supplementThreshold: number;
  retries: number;
}

function parseCliArgs(argv: Array<string>): CliConfig {
  const cfg: CliConfig = {
    input: "data/pilot/kousoku-pilot-15.jsonl",
    out: "data/pilot/extracted-pilot-15.jsonl",
    concurrency: 8,
    maxChunkChars: 2000,
    providerID: "opencode-go",
    modelID: "muse-ember-1.1",
    variant: "low",
    limit: Number.POSITIVE_INFINITY,
    port: 49_812,
    serverUrl: null,
    serverPassword: null,
    supplement: true,
    supplementThreshold: 0.8,
    retries: 4,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--input") {
      cfg.input = argv[++i] ?? cfg.input;
    } else if (arg === "--out") {
      cfg.out = argv[++i] ?? cfg.out;
    } else if (arg === "--concurrency") {
      cfg.concurrency = Math.max(1, Number.parseInt(argv[++i] ?? "8", 10) || 8);
    } else if (arg === "--max-chunk-chars") {
      cfg.maxChunkChars = Math.max(800, Number.parseInt(argv[++i] ?? "2000", 10) || 2000);
    } else if (arg === "--model") {
      const raw = argv[++i] ?? "";
      const slash = raw.indexOf("/");
      if (slash > 0) {
        cfg.providerID = raw.slice(0, slash);
        cfg.modelID = raw.slice(slash + 1);
      }
    } else if (arg === "--variant") {
      cfg.variant = argv[++i] ?? cfg.variant;
    } else if (arg === "--limit") {
      cfg.limit = Number.parseInt(argv[++i] ?? "", 10) || cfg.limit;
    } else if (arg === "--port") {
      cfg.port = Number.parseInt(argv[++i] ?? "49812", 10) || 49_812;
    } else if (arg === "--server") {
      cfg.serverUrl = argv[++i] ?? null;
    } else if (arg === "--password") {
      cfg.serverPassword = argv[++i] ?? null;
    } else if (arg === "--no-supplement") {
      cfg.supplement = false;
    } else if (arg === "--retries") {
      cfg.retries = Math.max(1, Number.parseInt(argv[++i] ?? "4", 10) || 4);
    }
  }
  return cfg;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function startOpencodeServer(
  port: number,
): Promise<{ proc: ChildProcess; url: string; password: string }> {
  const proc = spawn("opencode", ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  const info = await new Promise<{ url: string; password: string }>((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => {
      reject(new Error(`opencode serve startup timeout: ${buffer}`));
    }, 20_000);

    const decoder = new TextDecoder();
    const onData = (chunk: Uint8Array) => {
      buffer += decoder.decode(chunk, { stream: true });
      const urlMatch = buffer.match(/server listening on (http:\/\/[^\s]+)/);
      const pwMatch = buffer.match(/server password ([^\s]+)/);
      if (urlMatch?.[1] && pwMatch?.[1]) {
        clearTimeout(timer);
        resolve({ url: urlMatch[1], password: pwMatch[1] });
      }
    };

    proc.stdout?.on("data", onData);
    proc.stderr?.on("data", onData);
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`opencode serve exited (${String(code)}): ${buffer}`));
    });
  });

  return { proc, ...info };
}

const LlmNumericCriterionSchema = z.object({
  kind: z.string().optional(),
  raw: z.string().optional(),
});

const LlmRawAtomSchema = z.object({
  domain: z.string().nullish(),
  topic: z.string().nullish(),
  rule_type: z.string().nullish(),
  summary: z.string().nullish(),
  target_gender: z.string().nullish(),
  target_group: z.string().nullish(),
  conditions: z.array(z.unknown()).nullish(),
  exceptions: z.array(z.unknown()).nullish(),
  numeric_criteria: z.array(z.unknown()).nullish(),
  sanction: z.string().nullish(),
  procedure_required: z.string().nullish(),
  vagueness_markers: z.array(z.unknown()).nullish(),
  rights_signals: z.array(z.unknown()).nullish(),
  section_heading: z.string().nullish(),
  quote: z.string().nullish(),
});

const LlmEnvelopeSchema = z.object({
  items: z.array(z.unknown()),
});

const OpencodeErrorSchema = z.object({
  retryAfterMs: z.number().optional(),
});

const OpencodeGenerateSchema = z.object({
  data: z.object({ text: z.string().optional() }).optional(),
});

const CheckpointLineSchema = z.object({
  schoolCode: z.string(),
});

const InputSchoolSchema = z.object({
  code: z.string(),
  prefecture: z.string().default(""),
  prefectureName: z.string().nullable().default(null),
  schoolName: z.string(),
  title: z.string().default(""),
  url: z.string().default(""),
  publishedAt: z.string().nullable().default(null),
  modifiedAt: z.string().nullable().default(null),
  lead: z.string().nullable().default(null),
  sections: z
    .array(
      z.object({
        heading: z.string().nullable(),
        level: z.number().nullable(),
        blocks: z.array(z.never()).catch([]),
      }),
    )
    .default([]),
  text: z.string(),
});

function parseStringArray(value: Array<unknown> | null | undefined): Array<string> {
  if (!value) {
    return [];
  }
  const out: Array<string> = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim());
    }
  }
  return out;
}

function parseRawRuleAtoms(text: string): Array<RawRuleAtom> {
  let cleaned = text.trim();
  // コードフェンスが混入していた場合は剥がす
  if (cleaned.startsWith("```")) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  // 先頭・末尾の余計なテキストがあれば最外 JSON オブジェクトを切り出す
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  const parsed: unknown = JSON.parse(cleaned);
  const env = LlmEnvelopeSchema.safeParse(parsed);
  const rawList = env.success ? env.data.items : Array.isArray(parsed) ? parsed : [];

  const atoms: Array<RawRuleAtom> = [];
  for (const rawEntry of rawList) {
    const parsedEntry = LlmRawAtomSchema.safeParse(rawEntry);
    if (!parsedEntry.success) {
      continue;
    }
    const entry = parsedEntry.data;
    const quote = entry.quote?.trim() ?? "";
    const topic = entry.topic?.trim() ?? "";
    if (!quote || !topic) {
      continue;
    }

    const numericCriteria: Array<{ kind: string; raw: string }> = [];
    for (const rawNum of entry.numeric_criteria ?? []) {
      const parsedNum = LlmNumericCriterionSchema.safeParse(rawNum);
      if (parsedNum.success && parsedNum.data.raw?.trim()) {
        numericCriteria.push({
          kind: parsedNum.data.kind?.trim() || "other",
          raw: parsedNum.data.raw.trim(),
        });
      }
    }

    atoms.push({
      domain: entry.domain?.trim() || "その他",
      topic,
      rule_type: normalizeRuleType(entry.rule_type),
      summary: entry.summary?.trim() || topic,
      target_gender: normalizeTargetGender(entry.target_gender),
      target_group: entry.target_group?.trim() || null,
      conditions: parseStringArray(entry.conditions),
      exceptions: parseStringArray(entry.exceptions),
      numeric_criteria: numericCriteria,
      sanction: entry.sanction?.trim() || null,
      procedure_required: entry.procedure_required?.trim() || null,
      vagueness_markers: parseStringArray(entry.vagueness_markers),
      rights_signals: [
        ...new Set(parseStringArray(entry.rights_signals).map(normalizeRightsSignal)),
      ],
      section_heading: entry.section_heading?.trim() || null,
      quote,
    });
  }
  return atoms;
}

class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  private limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
    this.active += 1;
  }

  release(): void {
    this.active -= 1;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}

async function generateAtomsWithRetry(params: {
  baseUrl: string;
  authHeader: string;
  providerID: string;
  modelID: string;
  variant: string;
  prompt: string;
  retries: number;
  semaphore: Semaphore;
}): Promise<Array<RawRuleAtom>> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < params.retries; attempt++) {
    await params.semaphore.acquire();
    try {
      const response = await fetch(`${params.baseUrl}/api/experimental/generate/text`, {
        method: "POST",
        headers: {
          Authorization: params.authHeader,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          prompt: params.prompt,
          model: {
            providerID: params.providerID,
            id: params.modelID,
            variant: params.variant,
          },
        }),
      });

      const bodyText = await response.text();
      if (!response.ok) {
        let retryMs = 2000 * (attempt + 1);
        try {
          const parsedErr = OpencodeErrorSchema.safeParse(JSON.parse(bodyText));
          if (parsedErr.success && typeof parsedErr.data.retryAfterMs === "number") {
            retryMs = Math.min(parsedErr.data.retryAfterMs, 30_000);
          }
        } catch {
          // ignore non-json error
        }
        lastError = new Error(`HTTP ${response.status}: ${bodyText.slice(0, 240)}`);
        if (attempt + 1 < params.retries) {
          await sleep(retryMs);
          continue;
        }
        throw lastError;
      }

      const parsedPayload = OpencodeGenerateSchema.safeParse(JSON.parse(bodyText));
      const generatedText = parsedPayload.success ? (parsedPayload.data.data?.text ?? "") : "";

      return parseRawRuleAtoms(generatedText);
    } catch (error) {
      lastError = error;
      if (attempt + 1 < params.retries) {
        await sleep(1500 * (attempt + 1));
      }
    } finally {
      params.semaphore.release();
    }
  }

  if (typeof lastError === "object" && lastError !== null && "message" in lastError) {
    throw new Error(String(lastError.message));
  }
  throw new Error(String(lastError));
}

async function main() {
  const cfg = parseCliArgs(process.argv.slice(2));
  const rawInput = await readFile(cfg.input, "utf8");
  const allSchools: Array<InputSchoolRecord> = [];
  for (const line of rawInput.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const parsed = InputSchoolSchema.safeParse(JSON.parse(trimmed));
    if (parsed.success) {
      allSchools.push(parsed.data);
    }
  }

  // 既に抽出済みの schoolCode を読み込んで再開可能にする
  const doneCodes = new Set<string>();
  try {
    const existingOut = await readFile(cfg.out, "utf8");
    for (const line of existingOut.split("\n")) {
      if (!line.trim()) {
        continue;
      }
      const parsed = CheckpointLineSchema.safeParse(JSON.parse(line));
      if (parsed.success) {
        doneCodes.add(parsed.data.schoolCode);
      }
    }
  } catch {
    // 出力ファイル未作成
  }

  const pendingSchools = allSchools.filter((s) => !doneCodes.has(s.code)).slice(0, cfg.limit);

  process.stdout.write(
    `Loaded ${allSchools.length} schools (${doneCodes.size} already done, ${pendingSchools.length} to process)\n`,
  );
  process.stdout.write(
    `Model: ${cfg.providerID}/${cfg.modelID}#${cfg.variant} | concurrency=${cfg.concurrency} | maxChunkChars=${cfg.maxChunkChars}\n`,
  );

  if (pendingSchools.length === 0) {
    process.stdout.write("Nothing to process.\n");
    return;
  }

  await mkdir(dirname(cfg.out), { recursive: true });

  let ownedProc: ChildProcess | null = null;
  let baseUrl = cfg.serverUrl ?? "";
  let password = cfg.serverPassword ?? "";

  if (!baseUrl) {
    const started = await startOpencodeServer(cfg.port);
    ownedProc = started.proc;
    baseUrl = started.url;
    password = started.password;
    process.stdout.write(`Started opencode serve at ${baseUrl}\n`);
  }

  const authHeader = `Basic ${btoa(`opencode:${password}`)}`;
  const semaphore = new Semaphore(cfg.concurrency);
  let completed = 0;
  let writeChain = Promise.resolve();

  try {
    const schoolTasks = pendingSchools.map(async (school) => {
      const t0 = Date.now();
      const chunks = buildSchoolChunks(school, cfg.maxChunkChars);

      // 学校内の全チャンクを並列抽出
      const chunkResults = await Promise.all(
        chunks.map(async (chunk) => {
          const prompt = buildExtractionPrompt(school, chunk);
          const atoms = await generateAtomsWithRetry({
            baseUrl,
            authHeader,
            providerID: cfg.providerID,
            modelID: cfg.modelID,
            variant: cfg.variant,
            prompt,
            retries: cfg.retries,
            semaphore,
          });
          return atoms.map((atom) => ({
            atom,
            chunkIndex: chunk.index,
            chunkStart: chunk.charStart,
          }));
        }),
      );

      const combinedRaw = chunkResults.flat();
      let measured = verifyAndMeasureSchool(school, combinedRaw, Date.now() - t0, chunks.length);

      // 実質行カバレッジが閾値未満なら、未抽出行だけを対象に 1 回だけ補完抽出
      if (
        cfg.supplement &&
        measured.stats.substantiveLineCoverage < cfg.supplementThreshold &&
        measured.stats.uncoveredLineSamples.length > 0
      ) {
        const supPrompt = buildCoverageSupplementPrompt(
          school,
          measured.stats.uncoveredLineSamples,
        );
        try {
          const supAtoms = await generateAtomsWithRetry({
            baseUrl,
            authHeader,
            providerID: cfg.providerID,
            modelID: cfg.modelID,
            variant: cfg.variant,
            prompt: supPrompt,
            retries: 2,
            semaphore,
          });
          if (supAtoms.length > 0) {
            combinedRaw.push(
              ...supAtoms.map((atom) => ({
                atom,
                chunkIndex: -1,
                chunkStart: 0,
              })),
            );
            measured = verifyAndMeasureSchool(school, combinedRaw, Date.now() - t0, chunks.length);
          }
        } catch {
          // 補完パスの失敗は初回結果を維持
        }
      }

      const record: SchoolExtractionRecord = {
        schemaVersion: SCHEMA_VERSION,
        schoolCode: school.code,
        schoolName: school.schoolName,
        prefecture: school.prefecture,
        prefectureName: school.prefectureName,
        url: school.url,
        publishedAt: school.publishedAt,
        modifiedAt: school.modifiedAt,
        model: `${cfg.providerID}/${cfg.modelID}`,
        variant: cfg.variant,
        extractedAt: new Date().toISOString(),
        stats: measured.stats,
        items: measured.items,
      };

      // JSONL への追記を直列化して行破損を防ぐ
      writeChain = writeChain.then(async () => {
        await appendFile(cfg.out, `${JSON.stringify(record)}\n`);
        completed += 1;
        const st = record.stats;
        process.stdout.write(
          `[${completed}/${pendingSchools.length}] ${school.code} ${school.schoolName} | chunks=${st.chunkCount} items=${st.totalItems} exact=${(st.exactQuoteRate * 100).toFixed(1)}% verified=${(st.verifiedQuoteRate * 100).toFixed(1)}% charCov=${(st.substantiveCharCoverage * 100).toFixed(1)}% lineCov=${(st.substantiveLineCoverage * 100).toFixed(1)}% (${(st.durationMs / 1000).toFixed(1)}s)\n`,
        );
      });
      await writeChain;
    });

    await Promise.all(schoolTasks);
    process.stdout.write(`Done: wrote ${completed} schools -> ${cfg.out}\n`);
  } finally {
    if (ownedProc) {
      ownedProc.kill("SIGTERM");
    }
  }
}

await main();
