#!/usr/bin/env node
/**
 * OpenCode (opencode serve) + Muse Ember 並列 LegalRuleML 校則抽出ランナー。
 *
 * 使い方:
 *   bun scripts/extract-rules/run.ts \
 *     --input data/pilot/kousoku-pilot-15.jsonl \
 *     --out data/pilot/lrml-pilot-15.jsonl \
 *     --xml-dir data/pilot/lrml-xml \
 *     --concurrency 10 \
 *     --model opencode-go/muse-ember-1.1 \
 *     --variant low
 *
 * 機能:
 * - LegalRuleML v1.0 1:1 対応コンパクト JSON プロファイル (lrml-sr/1.0) で並列抽出
 * - 逐語引用 (q) の機械検証・実質カバレッジ計測・1回補完パス
 * - JSON -> LegalRuleML XML -> JSON の決定的往復変換を全校で機械検証
 * - 生成 XML を OASIS 公式 lrml-compact.xsd (ValidateLrml.java) で一括検証し JSONL へ記録
 * - 完了済み schoolCode をスキップする JSONL チェックポイント再開対応
 */
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { z } from "zod";
import { buildSchoolChunks } from "./chunker";
import { jsonToLegalRuleML } from "./lrml-codec";
import { LRML_PROFILE_ID } from "./lrml-types";
import type {
  InputSchoolRecord,
  LrmlBearerGender,
  LrmlCompactRule,
  LrmlDeontic,
  LrmlExtractionRecord,
  LrmlStatementKind,
  LrmlStrength,
} from "./lrml-types";
import { buildCoverageSupplementPrompt, buildExtractionPrompt } from "./prompt";
import { verifyAndBuildSchoolLrml } from "./verify";
import type { ChunkRuleEntry } from "./verify";

interface CliConfig {
  input: string;
  out: string;
  xmlDir: string;
  xsdPath: string;
  concurrency: number;
  maxChunkChars: number;
  providerID: string;
  modelID: string;
  variant: string;
  limit: number;
  port: number;
  serverUrl: string | null;
  serverPassword: string | null;
  serviceTier: string | null;
  supplement: boolean;
  supplementThreshold: number;
  retries: number;
  validateXsd: boolean;
}

function parseCliArgs(argv: Array<string>): CliConfig {
  const cfg: CliConfig = {
    input: "data/pilot/kousoku-pilot-15.jsonl",
    out: "data/pilot/lrml-pilot-15.jsonl",
    xmlDir: "data/pilot/lrml-xml",
    xsdPath: "schemas/legalruleml/compact/lrml-compact.xsd",
    concurrency: 10,
    maxChunkChars: 2000,
    providerID: "opencode-go",
    modelID: "muse-ember-1.1",
    variant: "low",
    limit: Number.POSITIVE_INFINITY,
    port: 49_812,
    serverUrl: null,
    serverPassword: null,
    serviceTier: null,
    supplement: true,
    supplementThreshold: 0.8,
    retries: 4,
    validateXsd: true,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--input") {
      cfg.input = argv[++i] ?? cfg.input;
    } else if (arg === "--out") {
      cfg.out = argv[++i] ?? cfg.out;
    } else if (arg === "--xml-dir") {
      cfg.xmlDir = argv[++i] ?? cfg.xmlDir;
    } else if (arg === "--xsd") {
      cfg.xsdPath = argv[++i] ?? cfg.xsdPath;
    } else if (arg === "--concurrency") {
      cfg.concurrency = Math.max(1, Number.parseInt(argv[++i] ?? "10", 10) || 10);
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
    } else if (arg === "--service-tier") {
      cfg.serviceTier = argv[++i] ?? null;
    } else if (arg === "--no-supplement") {
      cfg.supplement = false;
    } else if (arg === "--no-xsd") {
      cfg.validateXsd = false;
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

const LlmNumericSchema = z.object({
  k: z.string().optional(),
  v: z.string().optional(),
  op: z.string().optional(),
});

const LlmCompactRuleSchema = z.object({
  id: z.string().nullish(),
  k: z.string().nullish(),
  str: z.string().nullish(),
  d: z.string().nullish(),
  b: z.string().nullish(),
  bg: z.string().nullish(),
  aux: z.string().nullish(),
  dom: z.string().nullish(),
  top: z.string().nullish(),
  act: z.string().nullish(),
  if: z.array(z.unknown()).nullish(),
  or: z.array(z.unknown()).nullish(),
  ex: z.array(z.unknown()).nullish(),
  alt: z.array(z.unknown()).nullish(),
  t: z.array(z.unknown()).nullish(),
  num: z.array(z.unknown()).nullish(),
  proc: z.string().nullish(),
  pen: z.union([z.string(), z.array(z.unknown())]).nullish(),
  ov: z.array(z.unknown()).nullish(),
  vag: z.array(z.unknown()).nullish(),
  sig: z.array(z.unknown()).nullish(),
  sec: z.string().nullish(),
  q: z.string().nullish(),
  unrep: z.string().nullish(),
});

const LlmEnvelopeSchema = z.object({
  r: z.array(z.unknown()),
});

const OpencodeErrorSchema = z.object({
  retryAfterMs: z.number().optional(),
});

const OpencodeGenerateSchema = z.object({
  data: z.object({ text: z.string().optional() }).optional(),
});

const OpenAiChatSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }).optional(),
      }),
    )
    .optional(),
});

const FireworksConfigSchema = z.object({
  provider: z
    .object({
      "nexus-fireworks": z
        .object({
          options: z.object({
            apiKey: z.string(),
            baseURL: z.string(),
            headers: z.record(z.string(), z.string()).optional(),
          }),
        })
        .optional(),
    })
    .optional(),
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

function normalizeKind(raw: string | null | undefined): LrmlStatementKind {
  const s = raw?.trim().toUpperCase();
  if (s === "C" || s === "CONSTITUTIVE") {
    return "C";
  }
  if (s === "N" || s === "PENALTY") {
    return "N";
  }
  return "P";
}

function normalizeStrength(raw: string | null | undefined): LrmlStrength {
  const s = raw?.trim().toLowerCase();
  if (s === "strict" || s === "strictstrength") {
    return "strict";
  }
  if (s === "defeater") {
    return "defeater";
  }
  return "defeasible";
}

function normalizeDeontic(raw: string | null | undefined): LrmlDeontic {
  const s = raw?.trim();
  if (!s) {
    return "O";
  }
  const upper = s.toUpperCase();
  if (upper === "O" || upper === "OBLIGATION" || /義務|指定|強制/.test(s)) {
    return "O";
  }
  if (upper === "F" || upper === "PROHIBITION" || /禁止|不可/.test(s)) {
    return "F";
  }
  if (upper === "P" || upper === "PERMISSION" || /許可|自由/.test(s)) {
    return "P";
  }
  if (upper === "R" || upper === "RIGHT" || /権利/.test(s)) {
    return "R";
  }
  if (upper === "G" || upper === "GUIDELINE" || /努力|心がけ|訓示/.test(s)) {
    return "G";
  }
  return "O";
}

function normalizeGender(raw: string | null | undefined): LrmlBearerGender {
  const s = raw?.trim();
  if (!s) {
    return "all";
  }
  if (s === "male" || s === "female" || s === "gender_asymmetric" || s === "all") {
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

function normalizeSignal(raw: string): string {
  const s = raw.trim();
  if (s === "gender_asymmetric") {
    return "男女別規定";
  }
  return s;
}

function parseStringList(value: Array<unknown> | null | undefined): Array<string> {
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

function parseCompactRules(text: string): Array<LrmlCompactRule> {
  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }

  const parsed: unknown = JSON.parse(cleaned);
  const env = LlmEnvelopeSchema.safeParse(parsed);
  const rawList = env.success ? env.data.r : Array.isArray(parsed) ? parsed : [];

  const rules: Array<LrmlCompactRule> = [];
  for (let i = 0; i < rawList.length; i++) {
    const parsedEntry = LlmCompactRuleSchema.safeParse(rawList[i]);
    if (!parsedEntry.success) {
      continue;
    }
    const e = parsedEntry.data;
    const q = e.q?.trim() ?? "";
    const top = e.top?.trim() ?? "";
    if (!q || !top) {
      continue;
    }

    const kind = normalizeKind(e.k);
    const strength = normalizeStrength(e.str);
    const gender = normalizeGender(e.b);

    const nums: Array<{
      k: string;
      v: string;
      op?: "eq" | "lt" | "lte" | "gt" | "gte" | "range";
    }> = [];
    for (const rawNum of e.num ?? []) {
      const pn = LlmNumericSchema.safeParse(rawNum);
      if (pn.success && pn.data.v?.trim()) {
        const opRaw = pn.data.op?.trim();
        const op =
          opRaw === "eq" ||
          opRaw === "lt" ||
          opRaw === "lte" ||
          opRaw === "gt" ||
          opRaw === "gte" ||
          opRaw === "range"
            ? opRaw
            : undefined;
        nums.push({
          k: pn.data.k?.trim() || "other",
          v: pn.data.v.trim(),
          ...(op ? { op } : null),
        });
      }
    }

    const rule: LrmlCompactRule = {
      id: e.id?.trim() || `r${i + 1}`,
      dom: e.dom?.trim() || "その他",
      top,
      act: e.act?.trim() || top,
      q,
    };

    if (kind !== "P") {
      rule.k = kind;
    }
    if (kind !== "N" && strength !== "defeasible") {
      rule.str = strength;
    }
    if (kind === "P" || kind === "N") {
      rule.d = normalizeDeontic(e.d);
    }
    if (gender !== "all") {
      rule.b = gender;
    }
    if (e.bg?.trim()) {
      rule.bg = e.bg.trim();
    }
    if (e.aux?.trim()) {
      rule.aux = e.aux.trim();
    }

    const ifList = parseStringList(e.if);
    if (ifList.length > 0 && kind !== "N") {
      rule.if = ifList;
    }
    const orGroups: Array<Array<string>> = [];
    if (Array.isArray(e.or) && kind !== "N") {
      for (const rawGroup of e.or) {
        if (Array.isArray(rawGroup)) {
          const g = parseStringList(rawGroup);
          if (g.length > 0) {
            orGroups.push(g);
          }
        }
      }
    }
    if (orGroups.length > 0) {
      rule.or = orGroups;
    }
    const exList = parseStringList(e.ex);
    if (exList.length > 0 && kind !== "N") {
      rule.ex = exList;
    }
    const altList = parseStringList(e.alt);
    if (altList.length > 0) {
      rule.alt = altList;
    }
    const tList = parseStringList(e.t);
    if (tList.length > 0) {
      rule.t = tList;
    }
    if (nums.length > 0) {
      rule.num = nums;
    }
    if (e.proc?.trim()) {
      rule.proc = e.proc.trim();
    }
    if (kind === "P" && e.pen) {
      if (Array.isArray(e.pen)) {
        const steps = parseStringList(e.pen);
        if (steps.length >= 2) {
          rule.pen = steps;
        } else if (steps.length === 1 && steps[0]) {
          rule.pen = steps[0];
        }
      } else if (e.pen.trim()) {
        rule.pen = e.pen.trim();
      }
    }
    const ovList = parseStringList(e.ov);
    if (ovList.length > 0) {
      rule.ov = ovList;
    }
    const vagList = parseStringList(e.vag);
    if (vagList.length > 0) {
      rule.vag = vagList;
    }
    const sigList = [...new Set(parseStringList(e.sig).map(normalizeSignal))];
    if (sigList.length > 0) {
      rule.sig = sigList;
    }
    if (e.sec?.trim()) {
      rule.sec = e.sec.trim();
    }
    if (e.unrep?.trim()) {
      rule.unrep = e.unrep.trim();
    }

    rules.push(rule);
  }
  return rules;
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

async function runCodexExec(params: {
  modelID: string;
  effort: string;
  prompt: string;
}): Promise<string> {
  const outPath = join(
    tmpdir(),
    `lrml-codex-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.txt`,
  );
  const args = [
    "exec",
    "-m",
    params.modelID,
    ...(params.effort ? ["--effort", params.effort] : []),
    "--ephemeral",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "-o",
    outPath,
    "-",
  ];
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn("codex", args, { stdio: ["pipe", "ignore", "pipe"] });
      let stderrBuf = "";
      const decoder = new TextDecoder();
      child.stderr?.on("data", (chunk: Uint8Array) => {
        stderrBuf += decoder.decode(chunk, { stream: true });
      });
      child.on("error", (err) => reject(err));
      child.on("close", (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`codex exec exited (${String(code)}): ${stderrBuf.slice(-240)}`));
        }
      });
      child.stdin?.end(params.prompt, "utf8");
    });
    return await readFile(outPath, "utf8");
  } finally {
    await rm(outPath, { force: true });
  }
}

async function generateRulesWithRetry(params: {
  mode: "opencode" | "openai-compat" | "codex";
  baseUrl: string;
  authHeader: string;
  extraHeaders?: Record<string, string>;
  providerID: string;
  modelID: string;
  variant: string;
  serviceTier: string | null;
  prompt: string;
  retries: number;
  semaphore: Semaphore;
}): Promise<Array<LrmlCompactRule>> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt < params.retries; attempt++) {
    await params.semaphore.acquire();
    try {
      if (params.mode === "codex") {
        const generatedText = await runCodexExec({
          modelID: params.modelID,
          effort: params.variant,
          prompt: params.prompt,
        });
        return parseCompactRules(generatedText);
      }
      const endpoint =
        params.mode === "openai-compat"
          ? `${params.baseUrl}/chat/completions`
          : `${params.baseUrl}/api/experimental/generate/text`;
      const payloadBody =
        params.mode === "openai-compat"
          ? {
              model: params.modelID,
              messages: [{ role: "user", content: params.prompt }],
              max_tokens: 16_384,
              ...(params.serviceTier ? { service_tier: params.serviceTier } : null),
              ...(params.variant ? { reasoning_effort: params.variant } : null),
            }
          : {
              prompt: params.prompt,
              model: {
                providerID: params.providerID,
                id: params.modelID,
                variant: params.variant,
              },
            };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: params.authHeader,
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(params.extraHeaders ?? null),
        },
        body: JSON.stringify(payloadBody),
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

      const rawJson: unknown = JSON.parse(bodyText);
      let generatedText = "";
      if (params.mode === "openai-compat") {
        const parsedChat = OpenAiChatSchema.safeParse(rawJson);
        generatedText = parsedChat.success
          ? (parsedChat.data.choices?.[0]?.message?.content ?? "")
          : "";
      } else {
        const parsedPayload = OpencodeGenerateSchema.safeParse(rawJson);
        generatedText = parsedPayload.success ? (parsedPayload.data.data?.text ?? "") : "";
      }
      return parseCompactRules(generatedText);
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

function batchValidateXsd(
  xsdPath: string,
  xmlFiles: Array<string>,
): Map<string, { valid: boolean; error: string | null }> {
  const results = new Map<string, { valid: boolean; error: string | null }>();
  if (xmlFiles.length === 0) {
    return results;
  }

  // 引数長上限を避けるため 200 ファイルずつ一括検証
  const batchSize = 200;
  for (let i = 0; i < xmlFiles.length; i += batchSize) {
    const batch = xmlFiles.slice(i, i + batchSize);
    const proc = spawnSync("java", ["scripts/extract-rules/ValidateLrml.java", xsdPath, ...batch], {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    const stdout = proc.stdout ?? "";
    for (const line of stdout.split("\n")) {
      if (!line.trim()) {
        continue;
      }
      const [status, filePath, ...errParts] = line.split("\t");
      if (filePath) {
        results.set(filePath, {
          valid: status === "OK",
          error: status === "OK" ? null : errParts.join("\t") || "XSD validation failed",
        });
      }
    }
  }
  return results;
}

function isExtractionRecord(value: unknown): value is LrmlExtractionRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    "schoolCode" in value &&
    "stats" in value &&
    "doc" in value
  );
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

  // チェックポイント再開: 既に抽出済みの schoolCode をスキップ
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
    `Profile: ${LRML_PROFILE_ID} | Model: ${cfg.providerID}/${cfg.modelID}#${cfg.variant} | concurrency=${cfg.concurrency}\n`,
  );

  await mkdir(dirname(cfg.out), { recursive: true });
  await mkdir(cfg.xmlDir, { recursive: true });

  if (pendingSchools.length > 0) {
    let ownedProc: ChildProcess | null = null;
    let mode: "opencode" | "openai-compat" | "codex" = "opencode";
    let baseUrl = cfg.serverUrl ?? "";
    let authHeader = "";
    let extraHeaders: Record<string, string> | undefined;

    if (cfg.providerID === "codex") {
      mode = "codex";
      process.stdout.write(
        `Using Codex CLI (codex exec -m ${cfg.modelID} --effort ${cfg.variant})\n`,
      );
    } else if (cfg.providerID === "nexus-fireworks") {
      mode = "openai-compat";
      const homeDir = process.env.HOME ?? "";
      const ocRaw = await readFile(join(homeDir, ".config/opencode/opencode.json"), "utf8");
      const parsedCfg = FireworksConfigSchema.safeParse(JSON.parse(ocRaw));
      const fw = parsedCfg.success
        ? parsedCfg.data.provider?.["nexus-fireworks"]?.options
        : undefined;
      if (!fw) {
        throw new Error(
          "nexus-fireworks provider options not found in ~/.config/opencode/opencode.json",
        );
      }
      baseUrl = fw.baseURL.replace(/\/$/, "");
      authHeader = `Bearer ${fw.apiKey}`;
      extraHeaders = fw.headers;
      process.stdout.write(
        `Using Fireworks Nexus direct endpoint (${baseUrl}) | service_tier=${cfg.serviceTier ?? "default"}\n`,
      );
    } else {
      let password = cfg.serverPassword ?? "";
      if (!baseUrl) {
        const started = await startOpencodeServer(cfg.port);
        ownedProc = started.proc;
        baseUrl = started.url;
        password = started.password;
        process.stdout.write(`Started opencode serve at ${baseUrl}\n`);
      }
      authHeader = `Basic ${btoa(`opencode:${password}`)}`;
    }

    const semaphore = new Semaphore(cfg.concurrency);
    const errorLogPath = `${cfg.out}.errors.jsonl`;
    let completed = 0;
    let failed = 0;
    let nextIdx = 0;
    let writeChain = Promise.resolve();

    const processOneSchool = async (school: InputSchoolRecord): Promise<void> => {
      const t0 = Date.now();
      try {
        const chunks = buildSchoolChunks(school, cfg.maxChunkChars);

        const chunkResults = await Promise.all(
          chunks.map(async (chunk) => {
            const prompt = buildExtractionPrompt(school, chunk);
            const rules = await generateRulesWithRetry({
              mode,
              baseUrl,
              authHeader,
              extraHeaders,
              providerID: cfg.providerID,
              modelID: cfg.modelID,
              variant: cfg.variant,
              serviceTier: cfg.serviceTier,
              prompt,
              retries: cfg.retries,
              semaphore,
            });
            return rules.map((rule): ChunkRuleEntry => ({
              rule,
              chunkIndex: chunk.index,
              chunkStart: chunk.charStart,
            }));
          }),
        );

        const combinedRaw = chunkResults.flat();
        let measured = verifyAndBuildSchoolLrml(
          school,
          combinedRaw,
          Date.now() - t0,
          chunks.length,
        );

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
            const supRules = await generateRulesWithRetry({
              mode,
              baseUrl,
              authHeader,
              extraHeaders,
              providerID: cfg.providerID,
              modelID: cfg.modelID,
              variant: cfg.variant,
              serviceTier: cfg.serviceTier,
              prompt: supPrompt,
              retries: 2,
              semaphore,
            });
            if (supRules.length > 0) {
              combinedRaw.push(
                ...supRules.map((rule): ChunkRuleEntry => ({
                  rule,
                  chunkIndex: -1,
                  chunkStart: 0,
                })),
              );
              measured = verifyAndBuildSchoolLrml(
                school,
                combinedRaw,
                Date.now() - t0,
                chunks.length,
              );
            }
          } catch {
            // 補完失敗時は初回結果を維持
          }
        }

        const xmlPath = join(cfg.xmlDir, `${school.code}.lrml`);
        await writeFile(xmlPath, measured.xml, "utf8");

        const record: LrmlExtractionRecord = {
          profile: LRML_PROFILE_ID,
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
          doc: measured.doc,
          quoteAudit: measured.quoteAudit,
        };

        writeChain = writeChain.then(async () => {
          await appendFile(cfg.out, `${JSON.stringify(record)}\n`);
          completed += 1;
          const st = record.stats;
          process.stdout.write(
            `[${completed + failed}/${pendingSchools.length}] ${school.code} ${school.schoolName} | chunks=${st.chunkCount} rules=${st.totalRules} exact=${(st.exactQuoteRate * 100).toFixed(1)}% charCov=${(st.substantiveCharCoverage * 100).toFixed(1)}% lineCov=${(st.substantiveLineCoverage * 100).toFixed(1)}% rt=${st.roundTripOk ? "OK" : "FAIL"} unrep=${st.unrepCount} (${(st.durationMs / 1000).toFixed(1)}s)\n`,
          );
        });
        await writeChain;
      } catch (error) {
        const msg =
          typeof error === "object" && error !== null && "message" in error
            ? String(error.message)
            : String(error);
        writeChain = writeChain.then(async () => {
          await appendFile(
            errorLogPath,
            `${JSON.stringify({ schoolCode: school.code, schoolName: school.schoolName, error: msg, at: new Date().toISOString() })}\n`,
          );
          failed += 1;
          process.stderr.write(
            `[${completed + failed}/${pendingSchools.length}] FAIL ${school.code} ${school.schoolName}: ${msg.slice(0, 180)}\n`,
          );
        });
        await writeChain;
      }
    };

    try {
      const workerCount = Math.min(pendingSchools.length, Math.max(4, cfg.concurrency));
      const workers = Array.from({ length: workerCount }, async () => {
        while (nextIdx < pendingSchools.length) {
          const school = pendingSchools[nextIdx];
          nextIdx += 1;
          if (school) {
            await processOneSchool(school);
          }
        }
      });
      await Promise.all(workers);
      process.stdout.write(
        `Extraction loop finished: ok=${completed}, failed=${failed} (out=${cfg.out})\n`,
      );
    } finally {
      if (ownedProc) {
        ownedProc.kill("SIGTERM");
      }
    }
  }

  // 全出力レコードの XML を公式 OASIS lrml-compact.xsd で一括検証し、JSONL に xsdValid を記録
  if (cfg.validateXsd) {
    const rawOut = await readFile(cfg.out, "utf8");
    const records: Array<LrmlExtractionRecord> = [];
    const xmlFiles: Array<string> = [];

    for (const line of rawOut.split("\n")) {
      if (!line.trim()) {
        continue;
      }
      const parsed: unknown = JSON.parse(line);
      if (isExtractionRecord(parsed)) {
        records.push(parsed);
        const xmlPath = join(cfg.xmlDir, `${parsed.schoolCode}.lrml`);
        await writeFile(xmlPath, jsonToLegalRuleML(parsed.doc), "utf8");
        xmlFiles.push(xmlPath);
      }
    }

    process.stdout.write(
      `Validating ${xmlFiles.length} LegalRuleML XML files against ${cfg.xsdPath}...\n`,
    );
    const xsdResults = batchValidateXsd(cfg.xsdPath, xmlFiles);
    let xsdPassed = 0;
    const updatedLines: Array<string> = [];
    for (const rec of records) {
      const xmlPath = join(cfg.xmlDir, `${rec.schoolCode}.lrml`);
      const res = xsdResults.get(xmlPath);
      if (res) {
        rec.stats.xsdValid = res.valid;
        rec.stats.xsdError = res.error;
        if (res.valid) {
          xsdPassed += 1;
        }
      }
      updatedLines.push(JSON.stringify(rec));
    }

    await writeFile(cfg.out, `${updatedLines.join("\n")}\n`, "utf8");
    process.stdout.write(
      `Official OASIS XSD validation: ${xsdPassed}/${records.length} passed (${((xsdPassed / Math.max(1, records.length)) * 100).toFixed(1)}%)\n`,
    );
  }
}

await main();
