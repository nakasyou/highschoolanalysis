#!/usr/bin/env node
/**
 * LegalRuleML 抽出済み JSONL を集計し、quote一致率・カバレッジ・往復変換率・
 * OASIS XSD 適合率・LegalRuleML 構文分布・表現限界 (unrep) を出力する。
 *
 *   bun scripts/extract-rules/analyze.ts data/pilot/lrml-pilot-15.jsonl
 */
import { readFile } from "node:fs/promises";
import process from "node:process";
import type { LrmlExtractionRecord } from "./lrml-types";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const filePath = process.argv[2] ?? "data/pilot/lrml-pilot-15.jsonl";
const content = await readFile(filePath, "utf8");
const records: Array<LrmlExtractionRecord> = [];

function isExtractionRecord(value: unknown): value is LrmlExtractionRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    "schoolCode" in value &&
    "stats" in value &&
    "doc" in value
  );
}

for (const line of content.split("\n")) {
  if (!line.trim()) {
    continue;
  }
  const parsed: unknown = JSON.parse(line);
  if (isExtractionRecord(parsed)) {
    records.push(parsed);
  }
}

if (records.length === 0) {
  process.stdout.write("No records found.\n");
  process.exit(0);
}

const totalRules = records.reduce((acc, r) => acc + r.stats.totalRules, 0);
const totalExact = records.reduce((acc, r) => acc + r.stats.exactQuoteCount, 0);
const totalNorm = records.reduce((acc, r) => acc + r.stats.normalizedQuoteCount, 0);
const totalUnmatched = records.reduce((acc, r) => acc + r.stats.unmatchedQuoteCount, 0);

const totalRawChars = records.reduce((acc, r) => acc + r.stats.rawCharTotal, 0);
const totalRawCovered = records.reduce((acc, r) => acc + r.stats.rawCharCovered, 0);
const totalSubChars = records.reduce((acc, r) => acc + r.stats.substantiveCharTotal, 0);
const totalSubCovered = records.reduce((acc, r) => acc + r.stats.substantiveCharCovered, 0);
const totalSubLines = records.reduce((acc, r) => acc + r.stats.substantiveLineTotal, 0);
const totalSubLinesCovered = records.reduce((acc, r) => acc + r.stats.substantiveLineCovered, 0);

const roundTripPassed = records.filter((r) => r.stats.roundTripOk).length;
const xsdChecked = records.filter((r) => r.stats.xsdValid !== null).length;
const xsdPassed = records.filter((r) => r.stats.xsdValid === true).length;

const ruleCounts = records.map((r) => r.stats.totalRules).sort((a, b) => a - b);
const medianRules = ruleCounts[Math.floor(ruleCounts.length / 2)] ?? 0;

function countBy(values: Array<string>): Array<[string, number]> {
  const map = new Map<string, number>();
  for (const v of values) {
    if (!v) {
      continue;
    }
    map.set(v, (map.get(v) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

const allRules = records.flatMap((r) =>
  r.doc.r.map((rule) => ({
    ...rule,
    schoolName: r.schoolName,
    schoolCode: r.schoolCode,
    audit: r.quoteAudit.find((a) => a.id === rule.id),
  })),
);

const kinds = countBy(allRules.map((r) => r.k ?? "P"));
const strengths = countBy(
  allRules.map((r) => (r.k === "N" ? "n/a(Penalty)" : (r.str ?? "defeasible"))),
);
const deontics = countBy(allRules.map((r) => (r.k === "C" ? "n/a(Constitutive)" : (r.d ?? "O"))));
const genders = countBy(allRules.map((r) => r.b ?? "all"));
const domains = countBy(allRules.map((r) => r.dom));
const topics = countBy(allRules.map((r) => r.top));
const auxParties = countBy(allRules.map((r) => r.aux ?? ""));
const penalties = countBy(
  allRules.flatMap((r) => (Array.isArray(r.pen) ? r.pen : r.pen ? [r.pen] : [])),
);
const procs = countBy(allRules.map((r) => r.proc ?? ""));
const vagueness = countBy(allRules.flatMap((r) => r.vag ?? []));
const signals = countBy(allRules.flatMap((r) => r.sig ?? []));
const numKinds = countBy(allRules.flatMap((r) => (r.num ?? []).map((n) => n.k)));
const unreps = countBy(allRules.map((r) => r.unrep ?? ""));

const withIf = allRules.filter((r) => (r.if?.length ?? 0) > 0).length;
const withOr = allRules.filter((r) => (r.or?.length ?? 0) > 0).length;
const withEx = allRules.filter((r) => (r.ex?.length ?? 0) > 0).length;
const withAlt = allRules.filter((r) => (r.alt?.length ?? 0) > 0).length;
const withTime = allRules.filter((r) => (r.t?.length ?? 0) > 0).length;
const allTimeVals = allRules.flatMap((r) => r.t ?? []);
const isoTimeCount = allTimeVals.filter((t) => ISO_DATE_RE.test(t)).length;
const nonIsoTimeCount = allTimeVals.length - isoTimeCount;
const withNum = allRules.filter((r) => (r.num?.length ?? 0) > 0).length;
const withPen = allRules.filter((r) => Boolean(r.pen)).length;
const withSuborderPen = allRules.filter((r) => Array.isArray(r.pen)).length;
const withOv = allRules.filter((r) => (r.ov?.length ?? 0) > 0).length;
const totalOvLinks = allRules.reduce((acc, r) => acc + (r.ov?.length ?? 0), 0);
const withProc = allRules.filter((r) => Boolean(r.proc)).length;
const withAux = allRules.filter((r) => Boolean(r.aux)).length;
const withBg = allRules.filter((r) => Boolean(r.bg)).length;
const withUnrep = allRules.filter((r) => Boolean(r.unrep)).length;

const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "0.0%");

const out: Array<string> = [
  `=== LEGALRULEML PILOT SUMMARY (${records.length} schools, profile=${records[0]?.profile ?? "?"}) ===`,
  `Total extracted rules  : ${totalRules} (mean ${(totalRules / records.length).toFixed(1)}, median ${medianRules}, min ${ruleCounts[0]}, max ${ruleCounts.at(-1)})`,
  `Quote exact match      : ${totalExact}/${totalRules} (${pct(totalExact, totalRules)})`,
  `Quote normalized match : ${totalNorm}/${totalRules} (${pct(totalNorm, totalRules)})`,
  `Quote verified total   : ${totalExact + totalNorm}/${totalRules} (${pct(totalExact + totalNorm, totalRules)})`,
  `Quote unmatched        : ${totalUnmatched}/${totalRules} (${pct(totalUnmatched, totalRules)})`,
  `Raw char coverage      : ${totalRawCovered}/${totalRawChars} (${pct(totalRawCovered, totalRawChars)})`,
  `Substantive char cov   : ${totalSubCovered}/${totalSubChars} (${pct(totalSubCovered, totalSubChars)})`,
  `Substantive line cov   : ${totalSubLinesCovered}/${totalSubLines} (${pct(totalSubLinesCovered, totalSubLines)})`,
  `JSON<->LRML round-trip : ${roundTripPassed}/${records.length} (${pct(roundTripPassed, records.length)})`,
  `Official OASIS XSD     : ${xsdPassed}/${xsdChecked} (${pct(xsdPassed, xsdChecked)})`,
  `Unrepresentable notes  : ${withUnrep}/${totalRules} (${pct(withUnrep, totalRules)})`,
  "",
  "=== PER-SCHOOL METRICS ===",
  ...records.map(
    (r) =>
      `${r.schoolCode} | ${(r.prefectureName ?? r.prefecture).padEnd(4)} | ${r.schoolName} | chunks=${r.stats.chunkCount} rules=${r.stats.totalRules} exact=${pct(r.stats.exactQuoteCount, r.stats.totalRules)} subChar=${pct(r.stats.substantiveCharCovered, r.stats.substantiveCharTotal)} subLine=${pct(r.stats.substantiveLineCovered, r.stats.substantiveLineTotal)} rt=${r.stats.roundTripOk ? "OK" : "FAIL"} xsd=${r.stats.xsdValid ? "OK" : "FAIL"} unrep=${r.stats.unrepCount} (${(r.stats.durationMs / 1000).toFixed(1)}s)`,
  ),
  "",
  "=== LEGALRULEML CONSTRUCT DISTRIBUTION ===",
  `Statement kinds : ${kinds.map(([k, v]) => `${k}=${v}`).join(", ")}`,
  `Strengths       : ${strengths.map(([k, v]) => `${k}=${v}`).join(", ")}`,
  `Deontic modes   : ${deontics.map(([k, v]) => `${k}=${v}`).join(", ")}`,
  `Target gender   : ${genders.map(([k, v]) => `${k}=${v}`).join(", ")}`,
  `With bg (group) : ${withBg} (${pct(withBg, totalRules)})`,
  `With aux party  : ${withAux} (${pct(withAux, totalRules)})`,
  `With if (AND)   : ${withIf} (${pct(withIf, totalRules)})`,
  `With or (OR)    : ${withOr} (${pct(withOr, totalRules)}) -> ruleml:Or`,
  `With ex (Naf)   : ${withEx} (${pct(withEx, totalRules)})`,
  `With alt (enum) : ${withAlt} (${pct(withAlt, totalRules)})`,
  `With temporal   : ${withTime} (${pct(withTime, totalRules)}) [ISO xs:date=${isoTimeCount}, non-ISO recurring/situational=${nonIsoTimeCount}]`,
  `With numeric    : ${withNum} (${pct(withNum, totalRules)}) [${numKinds.map(([k, v]) => `${k}:${v}`).join(", ")}]`,
  `With inline pen : ${withPen} (${pct(withPen, totalRules)}) [${withSuborderPen} SuborderList] -> generates ${withPen} PenaltyStatement + ReparationStatement pairs`,
  `With override   : ${withOv} rules (${totalOvLinks} OverrideStatement links)`,
  `With procedure  : ${withProc} (${pct(withProc, totalRules)})`,
  "",
  "=== TOP DOMAINS ===",
  ...domains.slice(0, 16).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP 20 TOPICS ===",
  ...topics.slice(0, 20).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP AUXILIARY PARTIES ===",
  ...auxParties.slice(0, 12).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP RIGHTS SIGNALS ===",
  ...signals.slice(0, 15).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP PENALTIES ===",
  ...penalties.slice(0, 12).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP PROCEDURES ===",
  ...procs.slice(0, 12).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP VAGUENESS MARKERS ===",
  ...vagueness.slice(0, 12).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== UNREPRESENTABLE PATTERN NOTES (PROFILE EXTENSION CANDIDATES) ===",
  ...unreps.slice(0, 20).map(([k, v]) => `  [${v}x] ${k}`),
  "",
  "=== SAMPLE UNREPRESENTABLE RULES WITH QUOTES ===",
  ...allRules
    .filter((r) => Boolean(r.unrep))
    .slice(0, 15)
    .map(
      (r) =>
        `  [${r.schoolName}] unrep=${JSON.stringify(r.unrep)} | q=${JSON.stringify(r.q.slice(0, 90))}`,
    ),
  "",
  "=== UNMATCHED QUOTE SAMPLES ===",
  ...allRules
    .filter((r) => r.audit?.match === "unmatched")
    .slice(0, 10)
    .map((r) => `  [${r.schoolName}] (${r.top}) q=${JSON.stringify(r.q.slice(0, 100))}`),
  "",
  "=== XSD / ROUND-TRIP FAILURES (if any) ===",
  ...records.flatMap((r) =>
    !r.stats.roundTripOk || r.stats.xsdValid === false
      ? [
          `  [${r.schoolName}] rt=${r.stats.roundTripDiff ?? "OK"} | xsd=${r.stats.xsdError ?? "OK"}`,
        ]
      : [],
  ),
];

process.stdout.write(`${out.join("\n")}\n`);
