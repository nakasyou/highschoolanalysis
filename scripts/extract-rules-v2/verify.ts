import { isMetaBoilerplateLine } from "../extract-rules/chunker";
import { verifyQuoteAgainstText } from "../extract-rules/verify";
import { verifyV2RoundTrip } from "./codec";
import { LRML_V2_PROFILE_ID } from "./types";
import type {
  InputSchoolRecord,
  LogicalStructureMetrics,
  LrmlAtomTuple,
  LrmlV2Document,
  LrmlV2Rule,
  LrmlV2SchoolStats,
  RuleQuoteAudit,
} from "./types";

interface NormalizedIndex {
  normalized: string;
  origOffsets: Array<number>;
}

function buildNormalizedIndex(text: string): NormalizedIndex {
  const chars: Array<string> = [];
  const origOffsets: Array<number> = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (/[\s\u3000]/.test(ch)) {
      continue;
    }
    const nextCh = text[i + 1] ?? "";
    if (nextCh === "\u3099" || nextCh === "\u309A") {
      chars.push(`${ch}${nextCh}`.normalize("NFC"));
      origOffsets.push(i);
      i += 1;
      continue;
    }
    chars.push(ch);
    origOffsets.push(i);
  }
  return { normalized: chars.join(""), origOffsets };
}

function stripWhitespace(text: string): string {
  return text.normalize("NFC").replaceAll(/[\s\u3000]+/g, "");
}

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length === 0) {
    return [];
  }
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const first = sorted[0];
  if (!first) {
    return [];
  }
  const merged: Array<[number, number]> = [[first[0], first[1]]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = merged.at(-1);
    if (!cur || !prev) {
      continue;
    }
    if (cur[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push([cur[0], cur[1]]);
    }
  }
  return merged;
}

function countNonWsInRange(text: string, start: number, end: number): number {
  let count = 0;
  for (let i = Math.max(0, start); i < Math.min(text.length, end); i++) {
    const ch = text[i] ?? "";
    if (!/[\s\u3000]/.test(ch)) {
      count += 1;
    }
  }
  return count;
}

function countNonWsOverlap(
  text: string,
  intervals: Array<[number, number]>,
  rangeStart: number,
  rangeEnd: number,
): number {
  let total = 0;
  for (const [s, e] of intervals) {
    const lo = Math.max(s, rangeStart);
    const hi = Math.min(e, rangeEnd);
    if (lo < hi) {
      total += countNonWsInRange(text, lo, hi);
    }
  }
  return total;
}

function tupleRel(t: LrmlAtomTuple): string {
  return t[0].startsWith("!") ? t[0].slice(1) : t[0];
}

function tupleHasVar(t: LrmlAtomTuple): boolean {
  return t.slice(1).some((a) => a.startsWith("?") && a.length > 1);
}

function isAtomTuple(value: LrmlAtomTuple | Array<LrmlAtomTuple>): value is LrmlAtomTuple {
  return typeof value[0] === "string";
}

function ruleAllTuples(r: LrmlV2Rule): Array<LrmlAtomTuple> {
  const out: Array<LrmlAtomTuple> = [r.then];
  for (const a of r.if ?? []) {
    out.push(a);
  }
  for (const g of r.or ?? []) {
    for (const a of g) {
      out.push(a);
    }
  }
  for (const a of r.ex ?? []) {
    out.push(a);
  }
  if (r.pen) {
    if (isAtomTuple(r.pen)) {
      out.push(r.pen);
    } else {
      for (const a of r.pen) {
        out.push(a);
      }
    }
  }
  return out;
}

export function measureLogicalStructure(rules: Array<LrmlV2Rule>): LogicalStructureMetrics {
  const total = rules.length;
  let rulesWithVar = 0;
  const predRuleCount = new Map<string, number>();
  const thenPredToRuleIds = new Map<string, Set<string>>();

  for (const r of rules) {
    const tuples = ruleAllTuples(r);
    if (tuples.some(tupleHasVar)) {
      rulesWithVar += 1;
    }
    const predsInRule = new Set<string>();
    for (const t of tuples) {
      predsInRule.add(tupleRel(t));
    }
    for (const p of predsInRule) {
      predRuleCount.set(p, (predRuleCount.get(p) ?? 0) + 1);
    }
    const thenRel = tupleRel(r.then);
    const set = thenPredToRuleIds.get(thenRel) ?? new Set<string>();
    set.add(r.id);
    thenPredToRuleIds.set(thenRel, set);
  }

  let inferenceChainEdges = 0;
  const chainedRuleIds = new Set<string>();
  for (const r of rules) {
    const premiseTuples: Array<LrmlAtomTuple> = [
      ...(r.if ?? []),
      ...(r.or ?? []).flat(),
      ...(r.ex ?? []),
    ];
    for (const pt of premiseTuples) {
      const providers = thenPredToRuleIds.get(tupleRel(pt));
      if (!providers) {
        continue;
      }
      for (const provId of providers) {
        if (provId !== r.id) {
          inferenceChainEdges += 1;
          chainedRuleIds.add(provId);
          chainedRuleIds.add(r.id);
        }
      }
    }
  }

  const uniquePredicates = predRuleCount.size;
  let reusedPredicates = 0;
  for (const c of predRuleCount.values()) {
    if (c >= 2) {
      reusedPredicates += 1;
    }
  }

  const overrideLinks = rules.reduce((acc, r) => acc + (r.ov?.length ?? 0), 0);
  const reparationLinks = rules.filter((r) => Boolean(r.pen)).length;
  const violationLinks = rules.reduce((acc, r) => acc + (r.viol?.length ?? 0), 0);

  // 論理リント計測: A => F(A) 自己参照禁止 / _or_ や 40文字超の肥大定数 / 未参照の Constitutive
  let selfRefProhibitions = 0;
  let compoundOrConstants = 0;
  const premisePredsAll = new Set<string>();

  for (const r of rules) {
    const premiseTuples: Array<LrmlAtomTuple> = [
      ...(r.if ?? []),
      ...(r.or ?? []).flat(),
      ...(r.ex ?? []),
    ];
    for (const pt of premiseTuples) {
      premisePredsAll.add(tupleRel(pt));
    }
    if ((r.k ?? "P") === "P" && r.d === "F") {
      const thenKey = JSON.stringify(r.then);
      if (premiseTuples.some((pt) => JSON.stringify(pt) === thenKey)) {
        selfRefProhibitions += 1;
      }
    }
    for (const t of ruleAllTuples(r)) {
      for (const arg of t.slice(1)) {
        if (!arg.startsWith("?") && (/_or_/i.test(arg) || arg.length > 40)) {
          compoundOrConstants += 1;
        }
      }
    }
  }

  let unusedConstitutives = 0;
  for (const r of rules) {
    if (r.k === "C" && !premisePredsAll.has(tupleRel(r.then))) {
      unusedConstitutives += 1;
    }
  }

  return {
    rulesWithVar,
    varUsageRate: total > 0 ? rulesWithVar / total : 0,
    uniquePredicates,
    reusedPredicates,
    predicateReuseRate: uniquePredicates > 0 ? reusedPredicates / uniquePredicates : 0,
    inferenceChainEdges,
    chainedRules: chainedRuleIds.size,
    overrideLinks,
    reparationLinks,
    violationLinks,
    selfRefProhibitions,
    compoundOrConstants,
    unusedConstitutives,
  };
}

export interface ChunkV2RuleEntry {
  rule: LrmlV2Rule;
  chunkIndex: number;
  chunkStart: number;
}

export function verifyAndBuildSchoolV2(
  school: InputSchoolRecord,
  rawEntries: Array<ChunkV2RuleEntry>,
  durationMs: number,
  chunkCount: number,
): {
  doc: LrmlV2Document;
  xml: string;
  quoteAudit: Array<RuleQuoteAudit>;
  stats: LrmlV2SchoolStats;
} {
  const fullText = school.text;
  const normIndex = buildNormalizedIndex(fullText);

  const headingSet = new Set(
    (school.sections ?? []).map((s) => s.heading?.trim()).filter((h): h is string => Boolean(h)),
  );

  const seen = new Set<string>();
  const kept: Array<{ globalId: string; entry: ChunkV2RuleEntry }> = [];
  const chunkLocalToGlobal = new Map<string, string>();

  for (const entry of rawEntries) {
    const { rule, chunkIndex } = entry;
    const dedupeKey = `${stripWhitespace(rule.q)}|${rule.k ?? "P"}|${rule.d ?? ""}|${JSON.stringify(rule.if ?? [])}|${JSON.stringify(rule.then)}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    const globalId = `r${kept.length + 1}`;
    chunkLocalToGlobal.set(`${chunkIndex}:${rule.id}`, globalId);
    kept.push({ globalId, entry });
  }

  const rules: Array<LrmlV2Rule> = [];
  const quoteAudit: Array<RuleQuoteAudit> = [];
  const coveredIntervals: Array<[number, number]> = [];

  for (const { globalId, entry } of kept) {
    const { rule, chunkIndex, chunkStart } = entry;
    const remappedOv = rule.ov
      ?.map((ref) => chunkLocalToGlobal.get(`${chunkIndex}:${ref}`))
      .filter((id): id is string => Boolean(id) && id !== globalId);
    const remappedViol = rule.viol
      ?.map((ref) => chunkLocalToGlobal.get(`${chunkIndex}:${ref}`))
      .filter((id): id is string => Boolean(id) && id !== globalId);

    const resolved: LrmlV2Rule = {
      ...rule,
      id: globalId,
      ...(remappedOv && remappedOv.length > 0 ? { ov: remappedOv } : { ov: undefined }),
      ...(remappedViol && remappedViol.length > 0 ? { viol: remappedViol } : { viol: undefined }),
    };

    const verification = verifyQuoteAgainstText(
      resolved.q,
      fullText,
      normIndex,
      chunkStart,
      coveredIntervals,
    );
    if (verification.match !== "unmatched" && verification.start >= 0) {
      coveredIntervals.push([verification.start, verification.end]);
    }

    rules.push(resolved);
    quoteAudit.push({
      id: globalId,
      chunkIndex,
      match: verification.match,
      start: verification.start,
      end: verification.end,
    });
  }

  const rawDoc: LrmlV2Document = {
    p: LRML_V2_PROFILE_ID,
    sc: school.code,
    sn: school.schoolName,
    pr: school.prefecture,
    src: school.url,
    r: rules,
  };
  const rt = verifyV2RoundTrip(rawDoc);

  const merged = mergeIntervals(coveredIntervals);
  const rawCharTotal = countNonWsInRange(fullText, 0, fullText.length);
  const rawCharCovered = countNonWsOverlap(fullText, merged, 0, fullText.length);

  const lines = fullText.split("\n");
  let offset = 0;
  let substantiveCharTotal = 0;
  let substantiveCharCovered = 0;
  let substantiveLineTotal = 0;
  let substantiveLineCovered = 0;
  const uncoveredLineSamples: Array<string> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    offset = lineEnd + 1;

    const trimmed = line.trim();
    if (!trimmed || isMetaBoilerplateLine(line, lines[i - 1])) {
      continue;
    }
    if (headingSet.has(trimmed) || trimmed.length <= 4) {
      continue;
    }
    const lineNonWs = countNonWsInRange(fullText, lineStart, lineEnd);
    if (lineNonWs === 0) {
      continue;
    }

    const lineCoveredNonWs = countNonWsOverlap(fullText, merged, lineStart, lineEnd);
    substantiveCharTotal += lineNonWs;
    substantiveCharCovered += lineCoveredNonWs;
    substantiveLineTotal += 1;

    if (lineCoveredNonWs / lineNonWs >= 0.35) {
      substantiveLineCovered += 1;
    } else if (uncoveredLineSamples.length < 10) {
      uncoveredLineSamples.push(trimmed.slice(0, 120));
    }
  }

  const totalRules = rt.canonical.r.length;
  const exactQuoteCount = quoteAudit.filter((a) => a.match === "exact").length;
  const normalizedQuoteCount = quoteAudit.filter((a) => a.match === "normalized").length;
  const unmatchedQuoteCount = totalRules - exactQuoteCount - normalizedQuoteCount;
  const unrepCount = rt.canonical.r.filter((r) => Boolean(r.unrep)).length;
  const logic = measureLogicalStructure(rt.canonical.r);

  return {
    doc: rt.canonical,
    xml: rt.xml,
    quoteAudit,
    stats: {
      chunkCount,
      totalRules,
      exactQuoteCount,
      normalizedQuoteCount,
      unmatchedQuoteCount,
      exactQuoteRate: totalRules > 0 ? exactQuoteCount / totalRules : 0,
      verifiedQuoteRate: totalRules > 0 ? (exactQuoteCount + normalizedQuoteCount) / totalRules : 0,
      rawCharTotal,
      rawCharCovered,
      rawCharCoverage: rawCharTotal > 0 ? rawCharCovered / rawCharTotal : 0,
      substantiveCharTotal,
      substantiveCharCovered,
      substantiveCharCoverage:
        substantiveCharTotal > 0 ? substantiveCharCovered / substantiveCharTotal : 0,
      substantiveLineTotal,
      substantiveLineCovered,
      substantiveLineCoverage:
        substantiveLineTotal > 0 ? substantiveLineCovered / substantiveLineTotal : 0,
      uncoveredLineSamples,
      roundTripOk: rt.ok,
      roundTripDiff: rt.diff,
      xsdValid: null,
      xsdError: null,
      unrepCount,
      logic,
      durationMs,
    },
  };
}
