import { isMetaBoilerplateLine } from "./chunker";
import type {
  InputSchoolRecord,
  QuoteMatchKind,
  RawRuleAtom,
  SchoolExtractionStats,
  VerifiedRuleAtom,
} from "./types";

interface NormalizedIndex {
  normalized: string;
  /** normalized[i] が元の文字列の何文字目か */
  origOffsets: Array<number>;
}

/**
 * 空白・改行・タブを除去した正規化文字列と、元インデックス対応表を作る。
 * 表のタブ区切りや改行位置のわずかな揺れを許容した検証 (normalized match) に使う。
 */
function buildNormalizedIndex(text: string): NormalizedIndex {
  const chars: Array<string> = [];
  const origOffsets: Array<number> = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (/[\s\u3000]/.test(ch)) {
      continue;
    }
    chars.push(ch);
    origOffsets.push(i);
  }
  return { normalized: chars.join(""), origOffsets };
}

function stripWhitespace(text: string): string {
  return text.replaceAll(/[\s\u3000]+/g, "");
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

  // 1. 完全一致候補をすべて探し、担当チャンク付近かつ未カバーの出現箇所を優先選択する
  //    (男子制服表・女子制服表で同一テキスト行が複数回現れるケースを正しく別スパンに対応付ける)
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

  // 2. 空白・改行・タブ差異のみを許容した正規化一致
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

export function verifyAndMeasureSchool(
  school: InputSchoolRecord,
  rawItems: Array<{ atom: RawRuleAtom; chunkIndex: number; chunkStart: number }>,
  durationMs: number,
  chunkCount: number,
): { items: Array<VerifiedRuleAtom>; stats: SchoolExtractionStats } {
  const fullText = school.text;
  const normIndex = buildNormalizedIndex(fullText);

  const headingSet = new Set(
    (school.sections ?? []).map((s) => s.heading?.trim()).filter((h): h is string => Boolean(h)),
  );

  // 重複除去しつつ各 atom の quote を検証
  const seen = new Set<string>();
  const verifiedItems: Array<VerifiedRuleAtom> = [];
  const coveredIntervals: Array<[number, number]> = [];

  for (const { atom, chunkIndex, chunkStart } of rawItems) {
    const quote = typeof atom.quote === "string" ? atom.quote.trim() : "";
    const dedupeKey = `${stripWhitespace(quote)}|${atom.target_gender}|${atom.section_heading ?? ""}|${atom.topic}|${atom.summary}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);

    const verification = verifyQuoteAgainstText(
      quote,
      fullText,
      normIndex,
      chunkStart,
      coveredIntervals,
    );
    if (verification.match !== "unmatched" && verification.start >= 0) {
      coveredIntervals.push([verification.start, verification.end]);
    }

    verifiedItems.push({
      ...atom,
      quote,
      conditions: Array.isArray(atom.conditions) ? atom.conditions.filter(Boolean) : [],
      exceptions: Array.isArray(atom.exceptions) ? atom.exceptions.filter(Boolean) : [],
      numeric_criteria: Array.isArray(atom.numeric_criteria) ? atom.numeric_criteria : [],
      vagueness_markers: Array.isArray(atom.vagueness_markers)
        ? atom.vagueness_markers.filter(Boolean)
        : [],
      rights_signals: Array.isArray(atom.rights_signals) ? atom.rights_signals.filter(Boolean) : [],
      chunkIndex,
      quoteVerification: verification,
    });
  }

  const merged = mergeIntervals(coveredIntervals);

  // 原文全体（非空白文字）のカバレッジ
  const rawCharTotal = countNonWsInRange(fullText, 0, fullText.length);
  const rawCharCovered = countNonWsOverlap(fullText, merged, 0, fullText.length);

  // 実質的な校則行（導入注記・目次・単独見出しを除いた行）のカバレッジ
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
    // 単独の見出し行や極短の表ヘッダラベル (<= 4文字) は実質ルール行から除外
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

    // 行の 35% 以上が quote で覆われていればカバー済みと判定
    if (lineCoveredNonWs / lineNonWs >= 0.35) {
      substantiveLineCovered += 1;
    } else if (uncoveredLineSamples.length < 10) {
      uncoveredLineSamples.push(trimmed.slice(0, 120));
    }
  }

  const totalItems = verifiedItems.length;
  const exactQuoteCount = verifiedItems.filter((i) => i.quoteVerification.match === "exact").length;
  const normalizedQuoteCount = verifiedItems.filter(
    (i) => i.quoteVerification.match === "normalized",
  ).length;
  const unmatchedQuoteCount = totalItems - exactQuoteCount - normalizedQuoteCount;

  return {
    items: verifiedItems,
    stats: {
      chunkCount,
      totalItems,
      exactQuoteCount,
      normalizedQuoteCount,
      unmatchedQuoteCount,
      exactQuoteRate: totalItems > 0 ? exactQuoteCount / totalItems : 0,
      verifiedQuoteRate: totalItems > 0 ? (exactQuoteCount + normalizedQuoteCount) / totalItems : 0,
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
      durationMs,
    },
  };
}
