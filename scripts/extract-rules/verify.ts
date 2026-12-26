import { isMetaBoilerplateLine } from "./chunker";
import { verifyRoundTrip } from "./lrml-codec";
import { LRML_PROFILE_ID } from "./lrml-types";
import type {
  InputSchoolRecord,
  LrmlCompactRule,
  LrmlSchoolDocument,
  LrmlSchoolStats,
  QuoteMatchKind,
  RuleQuoteAudit,
} from "./lrml-types";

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
    // macOS PDF 由来の NFD 結合濁点 (\u3099/\u309A) を直前文字と NFC 結合して正規化一致可能にする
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

function isSpanAlreadyCovered(
  coveredIntervals: Array<[number, number]>,
  start: number,
  end: number,
): boolean {
  return coveredIntervals.some(([s, e]) => s <= start && e >= end);
}

function findAllOccurrences(haystack: string, needle: string): Array<number> {
  const hits: Array<number> = [];
  if (!needle) {
    return hits;
  }
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) {
      break;
    }
    hits.push(idx);
    pos = idx + 1;
  }
  return hits;
}

export function verifyQuoteAgainstText(
  quote: string,
  fullText: string,
  normIndex: NormalizedIndex,
  preferStart = 0,
  coveredIntervals: Array<[number, number]> = [],
): { match: QuoteMatchKind; start: number; end: number } {
  const trimmed = quote.trim();
  if (!trimmed) {
    return { match: "unmatched", start: -1, end: -1 };
  }

  const exactHits = findAllOccurrences(fullText, trimmed);
  if (exactHits.length > 0) {
    const nearBound = Math.max(0, preferStart - 50);
    const ordered = [
      ...exactHits.filter((idx) => idx >= nearBound),
      ...exactHits.filter((idx) => idx < nearBound),
    ];
    const chosen =
      ordered.find((idx) => !isSpanAlreadyCovered(coveredIntervals, idx, idx + trimmed.length)) ??
      ordered[0] ??
      -1;
    if (chosen >= 0) {
      return {
        match: "exact",
        start: chosen,
        end: chosen + trimmed.length,
      };
    }
  }

  const normQuote = stripWhitespace(trimmed);
  if (normQuote.length >= 4) {
    const normHits = findAllOccurrences(normIndex.normalized, normQuote);
    if (normHits.length > 0) {
      const candidates: Array<{ start: number; end: number }> = [];
      for (const normIdx of normHits) {
        const start = normIndex.origOffsets[normIdx] ?? -1;
        const lastOrig = normIndex.origOffsets[normIdx + normQuote.length - 1] ?? -1;
        if (start >= 0 && lastOrig >= start) {
          candidates.push({ start, end: lastOrig + 1 });
        }
      }
      const nearBound = Math.max(0, preferStart - 50);
      const ordered = [
        ...candidates.filter((c) => c.start >= nearBound),
        ...candidates.filter((c) => c.start < nearBound),
      ];
      const chosen =
        ordered.find((c) => !isSpanAlreadyCovered(coveredIntervals, c.start, c.end)) ?? ordered[0];
      if (chosen) {
        return {
          match: "normalized",
          start: chosen.start,
          end: chosen.end,
        };
      }
    }
  }

  return { match: "unmatched", start: -1, end: -1 };
}

export interface ChunkRuleEntry {
  rule: LrmlCompactRule;
  chunkIndex: number;
  chunkStart: number;
}

/**
 * チャンク群から抽出されたルールを学校単位の LrmlSchoolDocument に統合し、
 * (1) チャンク内 ov 参照を保ったままグローバル ID 採番
 * (2) 逐語引用の機械検証＆文字/行カバレッジ計測
 * (3) LegalRuleML XML との決定的 1:1 往復変換検証
 * を一括実行する。
 */
export function verifyAndBuildSchoolLrml(
  school: InputSchoolRecord,
  rawEntries: Array<ChunkRuleEntry>,
  durationMs: number,
  chunkCount: number,
): {
  doc: LrmlSchoolDocument;
  xml: string;
  quoteAudit: Array<RuleQuoteAudit>;
  stats: LrmlSchoolStats;
} {
  const fullText = school.text;
  const normIndex = buildNormalizedIndex(fullText);

  const headingSet = new Set(
    (school.sections ?? []).map((s) => s.heading?.trim()).filter((h): h is string => Boolean(h)),
  );

  // 1. 重複除去しつつチャンクローカルID -> 文書内一意ID (r1, r2, ...) を採番
  const seen = new Set<string>();
  const kept: Array<{
    globalId: string;
    chunkKey: string;
    entry: ChunkRuleEntry;
  }> = [];
  const chunkLocalToGlobal = new Map<string, string>();

  for (const entry of rawEntries) {
    const { rule, chunkIndex } = entry;
    const q = rule.q.trim();
    const dedupeKey = `${stripWhitespace(q)}|${rule.b ?? "all"}|${rule.sec ?? ""}|${rule.top}|${rule.act}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    const globalId = `r${kept.length + 1}`;
    const chunkKey = `${chunkIndex}:${rule.id}`;
    chunkLocalToGlobal.set(chunkKey, globalId);
    kept.push({ globalId, chunkKey, entry });
  }

  // 2. ov 参照をチャンクローカルID -> グローバルIDへ解決しつつ逐語引用を検証
  const rules: Array<LrmlCompactRule> = [];
  const quoteAudit: Array<RuleQuoteAudit> = [];
  const coveredIntervals: Array<[number, number]> = [];

  for (const { globalId, entry } of kept) {
    const { rule, chunkIndex, chunkStart } = entry;
    const remappedOv = rule.ov
      ?.map((localRef) => chunkLocalToGlobal.get(`${chunkIndex}:${localRef}`))
      .filter((id): id is string => Boolean(id) && id !== globalId);

    const resolvedRule: LrmlCompactRule = {
      ...rule,
      id: globalId,
      ...(remappedOv && remappedOv.length > 0 ? { ov: remappedOv } : { ov: undefined }),
    };

    const verification = verifyQuoteAgainstText(
      resolvedRule.q,
      fullText,
      normIndex,
      chunkStart,
      coveredIntervals,
    );
    if (verification.match !== "unmatched" && verification.start >= 0) {
      coveredIntervals.push([verification.start, verification.end]);
    }

    rules.push(resolvedRule);
    quoteAudit.push({
      id: globalId,
      chunkIndex,
      match: verification.match,
      start: verification.start,
      end: verification.end,
    });
  }

  // 3. LegalRuleML 1:1 往復変換の機械検証
  const rawDoc: LrmlSchoolDocument = {
    p: LRML_PROFILE_ID,
    sc: school.code,
    sn: school.schoolName,
    pr: school.prefecture,
    src: school.url,
    r: rules,
  };
  const rt = verifyRoundTrip(rawDoc);

  // 4. カバレッジ計測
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
    if (!trimmed) {
      continue;
    }
    if (isMetaBoilerplateLine(line, lines[i - 1])) {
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
      durationMs,
    },
  };
}
