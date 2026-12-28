#!/usr/bin/env node
/**
 * lrml-sr/2.0 (一階述語論理・敗北可能論理 LegalRuleML) 並列抽出ランナー。
 * codex exec --json で input_tokens / cached_input_tokens / output_tokens を実測記録する。
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import process from "node:process";
import { z } from "zod";
import { buildSchoolChunks } from "../extract-rules/chunker";
import { jsonToLegalRuleMLV2 } from "./codec";
import { buildV2SupplementUserPrompt, buildV2UserPrompt, V2_SYSTEM_PROMPT } from "./prompt";
import { LRML_V2_PROFILE_ID } from "./types";
import type {
  InputSchoolRecord,
  LrmlAtomTuple,
  LrmlV2Deontic,
  LrmlV2ExtractionRecord,
  LrmlV2Kind,
  LrmlV2Rule,
  LrmlV2Strength,
} from "./types";
import { verifyAndBuildSchoolV2 } from "./verify";
import type { ChunkV2RuleEntry } from "./verify";

interface TokenUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  requests: number;
}

interface CliConfig {
  input: string;
  out: string;
  xmlDir: string;
  xsdPath: string;
  concurrency: number;
  maxChunkChars: number;
  modelID: string;
  effort: string;
  apiBase: string | null;
  apiKey: string | null;
  limit: number;
  supplement: boolean;
  retries: number;
}

function parseCliArgs(argv: Array<string>): CliConfig {
  const cfg: CliConfig = {
    input: "data/pilot/kousoku-v2-pilot-5.jsonl",
    out: "data/pilot/lrml-v2-pilot-5.jsonl",
    xmlDir: "data/pilot/lrml-v2-xml",
    xsdPath: "schemas/legalruleml/compact/lrml-compact.xsd",
    concurrency: 5,
    maxChunkChars: 8000,
    modelID: "gpt-6-luna",
    effort: "low",
    apiBase: null,
    apiKey: process.env.OPENAI_API_KEY ?? null,
    limit: Number.POSITIVE_INFINITY,
    supplement: true,
    retries: 3,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--input") {
      cfg.input = argv[++i] ?? cfg.input;
    } else if (a === "--out") {
      cfg.out = argv[++i] ?? cfg.out;
    } else if (a === "--xml-dir") {
      cfg.xmlDir = argv[++i] ?? cfg.xmlDir;
    } else if (a === "--concurrency") {
      cfg.concurrency = Math.max(1, Number.parseInt(argv[++i] ?? "5", 10) || 5);
    } else if (a === "--max-chunk-chars") {
      cfg.maxChunkChars = Math.max(1000, Number.parseInt(argv[++i] ?? "8000", 10) || 8000);
    } else if (a === "--model") {
      cfg.modelID = (argv[++i] ?? cfg.modelID).replace(/^codex\//, "");
    } else if (a === "--effort" || a === "--variant") {
      cfg.effort = argv[++i] ?? cfg.effort;
    } else if (a === "--api-base") {
      cfg.apiBase = (argv[++i] ?? "").replace(/\/$/, "") || null;
    } else if (a === "--api-key") {
      cfg.apiKey = argv[++i] ?? cfg.apiKey;
    } else if (a === "--limit") {
      cfg.limit = Number.parseInt(argv[++i] ?? "", 10) || cfg.limit;
    } else if (a === "--no-supplement") {
      cfg.supplement = false;
    } else if (a === "--retries") {
      cfg.retries = Math.max(1, Number.parseInt(argv[++i] ?? "3", 10) || 3);
    }
  }
  return cfg;
}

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

const CodexEventSchema = z.object({
  type: z.string(),
  item: z
    .object({
      type: z.string().optional(),
      text: z.string().optional(),
    })
    .optional(),
  usage: z
    .object({
      input_tokens: z.number().optional(),
      cached_input_tokens: z.number().optional(),
      output_tokens: z.number().optional(),
    })
    .optional(),
});

const LlmV2RuleSchema = z.object({
  id: z.string().nullish(),
  k: z.string().nullish(),
  str: z.string().nullish(),
  d: z.string().nullish(),
  b: z.string().nullish(),
  aux: z.string().nullish(),
  if: z.array(z.unknown()).nullish(),
  or: z.array(z.unknown()).nullish(),
  ex: z.array(z.unknown()).nullish(),
  viol: z.array(z.unknown()).nullish(),
  then: z.unknown(),
  pen: z.unknown().optional(),
  ov: z.array(z.unknown()).nullish(),
  dom: z.string().nullish(),
  vag: z.array(z.unknown()).nullish(),
  sig: z.array(z.unknown()).nullish(),
  sec: z.string().nullish(),
  q: z.string().nullish(),
  unrep: z.string().nullish(),
});

const LlmV2EnvelopeSchema = z.object({
  r: z.array(z.unknown()),
});

function parseTuple(value: unknown): LrmlAtomTuple | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  const rel = typeof value[0] === "string" ? value[0].trim() : "";
  if (!rel) {
    return null;
  }
  const args: Array<string> = [];
  for (let i = 1; i < value.length; i++) {
    const item: unknown = value[i];
    if (typeof item === "string" && item.trim()) {
      args.push(item.trim());
    } else if (typeof item === "number" || typeof item === "boolean") {
      args.push(String(item));
    }
  }
  return [rel, ...args];
}

function parseTupleArray(value: Array<unknown> | null | undefined): Array<LrmlAtomTuple> {
  if (!value) {
    return [];
  }
  const out: Array<LrmlAtomTuple> = [];
  for (const item of value) {
    const t = parseTuple(item);
    if (t) {
      out.push(t);
    }
  }
  return out;
}

function parseStrList(value: Array<unknown> | null | undefined): Array<string> {
  if (!value) {
    return [];
  }
  const out: Array<string> = [];
  for (const v of value) {
    if (typeof v === "string" && v.trim()) {
      out.push(v.trim());
    }
  }
  return out;
}

function parseV2Rules(text: string): Array<LrmlV2Rule> {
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
  const env = LlmV2EnvelopeSchema.safeParse(parsed);
  const rawList = env.success ? env.data.r : Array.isArray(parsed) ? parsed : [];

  const rules: Array<LrmlV2Rule> = [];
  for (let i = 0; i < rawList.length; i++) {
    const pe = LlmV2RuleSchema.safeParse(rawList[i]);
    if (!pe.success) {
      continue;
    }
    const e = pe.data;
    const q = e.q?.trim() ?? "";
    const thenTuple = parseTuple(e.then);
    if (!q || !thenTuple) {
      continue;
    }

    const kindRaw = e.k?.trim().toUpperCase();
    const kind: LrmlV2Kind = kindRaw === "C" ? "C" : kindRaw === "N" ? "N" : "P";
    const strRaw = e.str?.trim().toLowerCase();
    const strength: LrmlV2Strength =
      strRaw === "strict" ? "strict" : strRaw === "defeater" ? "defeater" : "defeasible";
    const dRaw = e.d?.trim().toUpperCase();
    const deontic: LrmlV2Deontic =
      dRaw === "F" || dRaw === "P" || dRaw === "R" || dRaw === "G" ? dRaw : "O";

    const rule: LrmlV2Rule = {
      id: e.id?.trim() || `r${i + 1}`,
      dom: e.dom?.trim() || "その他",
      then: thenTuple,
      q,
    };
    if (kind !== "P") {
      rule.k = kind;
    }
    if (kind !== "N" && strength !== "defeasible") {
      rule.str = strength;
    }
    if (kind === "P" || kind === "N") {
      rule.d = deontic;
    }
    if (e.b?.trim() && e.b.trim() !== "?s") {
      rule.b = e.b.trim();
    }
    if (e.aux?.trim()) {
      rule.aux = e.aux.trim();
    }

    if (kind !== "N") {
      const ifList = parseTupleArray(e.if);
      if (ifList.length > 0) {
        rule.if = ifList;
      }
      const orGroups: Array<Array<LrmlAtomTuple>> = [];
      for (const g of e.or ?? []) {
        if (Array.isArray(g)) {
          const parsedG = parseTupleArray(g);
          if (parsedG.length > 0) {
            orGroups.push(parsedG);
          }
        }
      }
      if (orGroups.length > 0) {
        rule.or = orGroups;
      }
      const exList = parseTupleArray(e.ex);
      if (exList.length > 0) {
        rule.ex = exList;
      }
      const violList = parseStrList(e.viol);
      if (violList.length > 0) {
        rule.viol = violList;
      }
    }

    if (kind === "P" && Array.isArray(e.pen) && e.pen.length > 0) {
      if (Array.isArray(e.pen[0])) {
        const steps = parseTupleArray(e.pen);
        if (steps.length >= 2) {
          rule.pen = steps;
        } else if (steps.length === 1 && steps[0]) {
          rule.pen = steps[0];
        }
      } else {
        const single = parseTuple(e.pen);
        if (single) {
          rule.pen = single;
        }
      }
    }

    const ovList = parseStrList(e.ov);
    if (ovList.length > 0) {
      rule.ov = ovList;
    }
    const vagList = parseStrList(e.vag);
    if (vagList.length > 0) {
      rule.vag = vagList;
    }
    const sigList = parseStrList(e.sig);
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

const OpenAiChatRespSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }).optional(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
      prompt_tokens_details: z.object({ cached_tokens: z.number().optional() }).optional(),
    })
    .optional(),
});

async function callOpenAiCompat(params: {
  apiBase: string;
  apiKey: string;
  modelID: string;
  effort: string;
  systemPrompt: string;
  userPrompt: string;
  retries: number;
}): Promise<{ text: string; usage: TokenUsage }> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < params.retries; attempt++) {
    try {
      const res = await fetch(`${params.apiBase}/v1/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: params.modelID,
          max_tokens: 32_768,
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
          ...(params.effort ? { reasoning_effort: params.effort } : null),
        }),
      });
      const bodyText = await res.text();
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}: ${bodyText.slice(0, 200)}`);
        if (attempt + 1 < params.retries) {
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 2000 * (attempt + 1));
          });
          continue;
        }
        throw lastErr;
      }
      const parsed = OpenAiChatRespSchema.safeParse(JSON.parse(bodyText));
      const text = parsed.success ? (parsed.data.choices?.[0]?.message?.content ?? "") : "";
      const u = parsed.success ? parsed.data.usage : undefined;
      return {
        text,
        usage: {
          inputTokens: u?.prompt_tokens ?? 0,
          cachedInputTokens: u?.prompt_tokens_details?.cached_tokens ?? 0,
          outputTokens: u?.completion_tokens ?? 0,
          requests: 1,
        },
      };
    } catch (error) {
      lastErr = error;
      if (attempt + 1 < params.retries) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 1500 * (attempt + 1));
        });
      }
    }
  }
  throw new Error(String(lastErr));
}

async function callCodexJson(params: {
  modelID: string;
  effort: string;
  prompt: string;
}): Promise<{ text: string; usage: TokenUsage }> {
  const args = [
    "exec",
    "-m",
    params.modelID,
    ...(params.effort ? ["--effort", params.effort] : []),
    "--ephemeral",
    "--skip-git-repo-check",
    "--sandbox",
    "read-only",
    "--json",
    "-",
  ];

  const stdoutText = await new Promise<string>((resolve, reject) => {
    const child = spawn("codex", args, { stdio: ["pipe", "pipe", "pipe"] });
    let outBuf = "";
    let errBuf = "";
    const dec = new TextDecoder();
    child.stdout?.on("data", (c: Uint8Array) => {
      outBuf += dec.decode(c, { stream: true });
    });
    child.stderr?.on("data", (c: Uint8Array) => {
      errBuf += dec.decode(c, { stream: true });
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) {
        resolve(outBuf);
      } else {
        reject(new Error(`codex exec exited (${String(code)}): ${errBuf.slice(-240)}`));
      }
    });
    child.stdin?.end(params.prompt, "utf8");
  });

  let lastAgentText = "";
  const usage: TokenUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, requests: 1 };

  for (const line of stdoutText.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) {
      continue;
    }
    try {
      const ev = CodexEventSchema.safeParse(JSON.parse(trimmed));
      if (!ev.success) {
        continue;
      }
      if (
        ev.data.type === "item.completed" &&
        ev.data.item?.type === "agent_message" &&
        ev.data.item.text
      ) {
        lastAgentText = ev.data.item.text;
      }
      if (ev.data.type === "turn.completed" && ev.data.usage) {
        usage.inputTokens += ev.data.usage.input_tokens ?? 0;
        usage.cachedInputTokens += ev.data.usage.cached_input_tokens ?? 0;
        usage.outputTokens += ev.data.usage.output_tokens ?? 0;
      }
    } catch {
      // ignore non-JSON lines
    }
  }

  return { text: lastAgentText, usage };
}

const CheckpointSchema = z.object({
  schoolCode: z.string(),
});

function isV2Record(value: unknown): value is LrmlV2ExtractionRecord {
  return Boolean(
    value &&
    typeof value === "object" &&
    "schoolCode" in value &&
    "doc" in value &&
    "stats" in value,
  );
}

async function main() {
  const cfg = parseCliArgs(process.argv.slice(2));
  const rawInput = await readFile(cfg.input, "utf8");
  const schools: Array<InputSchoolRecord> = [];
  for (const line of rawInput.split("\n")) {
    if (!line.trim()) {
      continue;
    }
    const p = InputSchoolSchema.safeParse(JSON.parse(line));
    if (p.success) {
      schools.push(p.data);
    }
  }

  // チェックポイント再開: 既に完了済みの schoolCode をスキップ
  const doneCodes = new Set<string>();
  try {
    const existing = await readFile(cfg.out, "utf8");
    for (const line of existing.split("\n")) {
      if (!line.trim()) {
        continue;
      }
      const p = CheckpointSchema.safeParse(JSON.parse(line));
      if (p.success) {
        doneCodes.add(p.data.schoolCode);
      }
    }
  } catch {
    // 出力ファイル未作成
  }

  const targetSchools = schools.filter((s) => !doneCodes.has(s.code)).slice(0, cfg.limit);
  await mkdir(dirname(cfg.out), { recursive: true });
  await mkdir(cfg.xmlDir, { recursive: true });

  const modelLabel = cfg.apiBase ? `api/${cfg.modelID}` : `codex/${cfg.modelID}`;
  const errorLogPath = `${cfg.out}.errors.jsonl`;
  const totalUsage: TokenUsage = {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    requests: 0,
  };
  process.stdout.write(
    `Loaded ${schools.length} schools (${doneCodes.size} already done, ${targetSchools.length} to process)\n`,
  );
  process.stdout.write(
    `Profile: ${LRML_V2_PROFILE_ID} | model=${modelLabel}#${cfg.effort} | concurrency=${cfg.concurrency} | maxChunkChars=${cfg.maxChunkChars}\n`,
  );

  let writeChain = Promise.resolve();
  let completed = 0;
  let failed = 0;
  let nextIdx = 0;

  const processOneSchool = async (school: InputSchoolRecord): Promise<void> => {
    const t0 = Date.now();
    try {
      const chunks = buildSchoolChunks(school, cfg.maxChunkChars);
      const schoolUsage: TokenUsage = {
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        requests: 0,
      };
      const combinedRaw: Array<ChunkV2RuleEntry> = [];

      for (const chunk of chunks) {
        const userPrompt = buildV2UserPrompt(school, chunk);
        const res = cfg.apiBase
          ? await callOpenAiCompat({
              apiBase: cfg.apiBase,
              apiKey: cfg.apiKey ?? "",
              modelID: cfg.modelID,
              effort: cfg.effort,
              systemPrompt: V2_SYSTEM_PROMPT,
              userPrompt,
              retries: cfg.retries,
            })
          : await callCodexJson({
              modelID: cfg.modelID,
              effort: cfg.effort,
              prompt: `${V2_SYSTEM_PROMPT}\n\n${userPrompt}`,
            });
        schoolUsage.inputTokens += res.usage.inputTokens;
        schoolUsage.cachedInputTokens += res.usage.cachedInputTokens;
        schoolUsage.outputTokens += res.usage.outputTokens;
        schoolUsage.requests += res.usage.requests;
        const rules = parseV2Rules(res.text);
        for (const rule of rules) {
          combinedRaw.push({ rule, chunkIndex: chunk.index, chunkStart: chunk.charStart });
        }
      }

      let measured = verifyAndBuildSchoolV2(school, combinedRaw, Date.now() - t0, chunks.length);

      if (
        cfg.supplement &&
        measured.stats.substantiveLineCoverage < 0.8 &&
        measured.stats.uncoveredLineSamples.length > 0
      ) {
        const supUser = buildV2SupplementUserPrompt(school, measured.stats.uncoveredLineSamples);
        try {
          const res = cfg.apiBase
            ? await callOpenAiCompat({
                apiBase: cfg.apiBase,
                apiKey: cfg.apiKey ?? "",
                modelID: cfg.modelID,
                effort: cfg.effort,
                systemPrompt: V2_SYSTEM_PROMPT,
                userPrompt: supUser,
                retries: 2,
              })
            : await callCodexJson({
                modelID: cfg.modelID,
                effort: cfg.effort,
                prompt: `${V2_SYSTEM_PROMPT}\n\n${supUser}`,
              });
          schoolUsage.inputTokens += res.usage.inputTokens;
          schoolUsage.cachedInputTokens += res.usage.cachedInputTokens;
          schoolUsage.outputTokens += res.usage.outputTokens;
          schoolUsage.requests += res.usage.requests;
          const supRules = parseV2Rules(res.text);
          for (const rule of supRules) {
            combinedRaw.push({ rule, chunkIndex: -1, chunkStart: 0 });
          }
          measured = verifyAndBuildSchoolV2(school, combinedRaw, Date.now() - t0, chunks.length);
        } catch {
          // keep initial
        }
      }

      const xmlPath = join(cfg.xmlDir, `${school.code}.lrml`);
      await writeFile(xmlPath, measured.xml, "utf8");

      const rec: LrmlV2ExtractionRecord = {
        profile: LRML_V2_PROFILE_ID,
        schoolCode: school.code,
        schoolName: school.schoolName,
        prefecture: school.prefecture,
        prefectureName: school.prefectureName,
        url: school.url,
        model: modelLabel,
        variant: cfg.effort,
        extractedAt: new Date().toISOString(),
        stats: measured.stats,
        doc: measured.doc,
        quoteAudit: measured.quoteAudit,
      };

      writeChain = writeChain.then(async () => {
        totalUsage.inputTokens += schoolUsage.inputTokens;
        totalUsage.cachedInputTokens += schoolUsage.cachedInputTokens;
        totalUsage.outputTokens += schoolUsage.outputTokens;
        totalUsage.requests += schoolUsage.requests;
        await appendFile(cfg.out, `${JSON.stringify(rec)}\n`);
        completed += 1;
        const st = rec.stats;
        process.stdout.write(
          `[${completed + failed}/${targetSchools.length}] ${school.code} ${school.schoolName} | rules=${st.totalRules} exact=${(st.exactQuoteRate * 100).toFixed(1)}% var=${(st.logic.varUsageRate * 100).toFixed(0)}% chains=${st.logic.inferenceChainEdges} ov=${st.logic.overrideLinks} lint(F=${st.logic.selfRefProhibitions},or=${st.logic.compoundOrConstants}) rt=${st.roundTripOk ? "OK" : "FAIL"} | tok(in=${schoolUsage.inputTokens},out=${schoolUsage.outputTokens}) (${(st.durationMs / 1000).toFixed(1)}s)\n`,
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
          `[${completed + failed}/${targetSchools.length}] FAIL ${school.code} ${school.schoolName}: ${msg.slice(0, 180)}\n`,
        );
      });
      await writeChain;
    }
  };

  if (targetSchools.length > 0) {
    const workerCount = Math.min(targetSchools.length, cfg.concurrency);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIdx < targetSchools.length) {
        const school = targetSchools[nextIdx];
        nextIdx += 1;
        if (school) {
          await processOneSchool(school);
        }
      }
    });
    await Promise.all(workers);
    process.stdout.write(`Extraction loop finished: ok=${completed}, failed=${failed}\n`);
  }

  // 公式 OASIS XSD 一括検証 (200件ずつバッチ)
  const rawOut = await readFile(cfg.out, "utf8");
  const records: Array<LrmlV2ExtractionRecord> = [];
  const xmlFiles: Array<string> = [];
  for (const line of rawOut.split("\n")) {
    if (!line.trim()) {
      continue;
    }
    const parsedRaw: unknown = JSON.parse(line);
    if (!isV2Record(parsedRaw)) {
      continue;
    }
    const r = parsedRaw;
    records.push(r);
    const p = join(cfg.xmlDir, `${r.schoolCode}.lrml`);
    await writeFile(p, jsonToLegalRuleMLV2(r.doc), "utf8");
    xmlFiles.push(p);
  }

  const xsdMap = new Map<string, { valid: boolean; error: string | null }>();
  for (let i = 0; i < xmlFiles.length; i += 200) {
    const batch = xmlFiles.slice(i, i + 200);
    const xsdProc = spawnSync(
      "java",
      ["scripts/extract-rules/ValidateLrml.java", cfg.xsdPath, ...batch],
      { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
    );
    for (const line of (xsdProc.stdout ?? "").split("\n")) {
      if (!line.trim()) {
        continue;
      }
      const [st, fp, ...err] = line.split("\t");
      if (fp) {
        xsdMap.set(fp, { valid: st === "OK", error: st === "OK" ? null : err.join(" ") });
      }
    }
  }
  let xsdOk = 0;
  const updatedLines: Array<string> = [];
  for (const r of records) {
    const res = xsdMap.get(join(cfg.xmlDir, `${r.schoolCode}.lrml`));
    if (res) {
      r.stats.xsdValid = res.valid;
      r.stats.xsdError = res.error;
      if (res.valid) {
        xsdOk += 1;
      }
    }
    updatedLines.push(JSON.stringify(r));
  }
  await writeFile(cfg.out, `${updatedLines.join("\n")}\n`, "utf8");

  const uncachedIn = totalUsage.inputTokens - totalUsage.cachedInputTokens;
  process.stdout.write(
    `\n=== MEASURED TOKEN USAGE (${totalUsage.requests} requests, ${records.length} schools) ===\n`,
  );
  process.stdout.write(`Total input_tokens        : ${totalUsage.inputTokens.toLocaleString()}\n`);
  process.stdout.write(
    `  - cached_input_tokens   : ${totalUsage.cachedInputTokens.toLocaleString()} (${((totalUsage.cachedInputTokens / Math.max(1, totalUsage.inputTokens)) * 100).toFixed(1)}%)\n`,
  );
  process.stdout.write(`  - uncached_input_tokens : ${uncachedIn.toLocaleString()}\n`);
  process.stdout.write(`Total output_tokens       : ${totalUsage.outputTokens.toLocaleString()}\n`);
  process.stdout.write(
    `Official OASIS XSD        : ${xsdOk}/${records.length} (${((xsdOk / Math.max(1, records.length)) * 100).toFixed(1)}%)\n`,
  );
}

await main();
