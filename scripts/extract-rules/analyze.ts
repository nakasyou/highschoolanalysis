#!/usr/bin/env node
/**
 * 抽出済み JSONL を集計し、quote一致率・カバレッジ・発見パターンの統計を出力する。
 *
 *   node scripts/extract-rules/analyze.ts data/pilot/extracted-pilot-15.jsonl
 */
import { readFile } from "node:fs/promises";
import process from "node:process";
import type { SchoolExtractionRecord } from "./types";

const filePath = process.argv[2] ?? "data/pilot/extracted-pilot-15.jsonl";
const content = await readFile(filePath, "utf8");
const records: Array<SchoolExtractionRecord> = [];

function isExtractionRecord(value: unknown): value is SchoolExtractionRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    "schoolCode" in value &&
    "stats" in value &&
    "items" in value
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

const totalItems = records.reduce((acc, r) => acc + r.stats.totalItems, 0);
const totalExact = records.reduce((acc, r) => acc + r.stats.exactQuoteCount, 0);
const totalNorm = records.reduce((acc, r) => acc + r.stats.normalizedQuoteCount, 0);
const totalUnmatched = records.reduce((acc, r) => acc + r.stats.unmatchedQuoteCount, 0);

const totalRawChars = records.reduce((acc, r) => acc + r.stats.rawCharTotal, 0);
const totalRawCovered = records.reduce((acc, r) => acc + r.stats.rawCharCovered, 0);
const totalSubChars = records.reduce((acc, r) => acc + r.stats.substantiveCharTotal, 0);
const totalSubCovered = records.reduce((acc, r) => acc + r.stats.substantiveCharCovered, 0);
const totalSubLines = records.reduce((acc, r) => acc + r.stats.substantiveLineTotal, 0);
const totalSubLinesCovered = records.reduce((acc, r) => acc + r.stats.substantiveLineCovered, 0);

const itemCounts = records.map((r) => r.stats.totalItems).sort((a, b) => a - b);
const medianItems = itemCounts[Math.floor(itemCounts.length / 2)] ?? 0;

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

const allItems = records.flatMap((r) =>
  r.items.map((item) => ({ ...item, schoolName: r.schoolName, schoolCode: r.schoolCode })),
);

const domains = countBy(allItems.map((i) => i.domain));
const topics = countBy(allItems.map((i) => i.topic));
const ruleTypes = countBy(allItems.map((i) => String(i.rule_type)));
const genders = countBy(allItems.map((i) => String(i.target_gender)));
const sanctions = countBy(allItems.map((i) => i.sanction ?? ""));
const procedures = countBy(allItems.map((i) => i.procedure_required ?? ""));
const vagueness = countBy(allItems.flatMap((i) => i.vagueness_markers ?? []));
const rightsSignals = countBy(allItems.flatMap((i) => i.rights_signals ?? []));
const numericKinds = countBy(
  allItems.flatMap((i) => (i.numeric_criteria ?? []).map((n) => n.kind)),
);

const withConditions = allItems.filter((i) => (i.conditions?.length ?? 0) > 0).length;
const withExceptions = allItems.filter((i) => (i.exceptions?.length ?? 0) > 0).length;
const withNumeric = allItems.filter((i) => (i.numeric_criteria?.length ?? 0) > 0).length;
const withSanction = allItems.filter((i) => Boolean(i.sanction)).length;
const withProcedure = allItems.filter((i) => Boolean(i.procedure_required)).length;

const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "0.0%");

const out: Array<string> = [
  `=== PILOT EXTRACTION SUMMARY (${records.length} schools) ===`,
  `Total extracted items : ${totalItems} (mean ${(totalItems / records.length).toFixed(1)}, median ${medianItems}, min ${itemCounts[0]}, max ${itemCounts.at(-1)})`,
  `Quote exact match     : ${totalExact}/${totalItems} (${pct(totalExact, totalItems)})`,
  `Quote normalized match: ${totalNorm}/${totalItems} (${pct(totalNorm, totalItems)})`,
  `Quote verified total  : ${totalExact + totalNorm}/${totalItems} (${pct(totalExact + totalNorm, totalItems)})`,
  `Quote unmatched       : ${totalUnmatched}/${totalItems} (${pct(totalUnmatched, totalItems)})`,
  `Raw char coverage     : ${totalRawCovered}/${totalRawChars} (${pct(totalRawCovered, totalRawChars)})`,
  `Substantive char cov  : ${totalSubCovered}/${totalSubChars} (${pct(totalSubCovered, totalSubChars)})`,
  `Substantive line cov  : ${totalSubLinesCovered}/${totalSubLines} (${pct(totalSubLinesCovered, totalSubLines)})`,
  "",
  "=== PER-SCHOOL METRICS ===",
  ...records.map(
    (r) =>
      `${r.schoolCode} | ${(r.prefectureName ?? r.prefecture).padEnd(4)} | ${r.schoolName} | chunks=${r.stats.chunkCount} items=${r.stats.totalItems} exact=${pct(r.stats.exactQuoteCount, r.stats.totalItems)} verified=${pct(r.stats.exactQuoteCount + r.stats.normalizedQuoteCount, r.stats.totalItems)} subChar=${pct(r.stats.substantiveCharCovered, r.stats.substantiveCharTotal)} subLine=${pct(r.stats.substantiveLineCovered, r.stats.substantiveLineTotal)} (${(r.stats.durationMs / 1000).toFixed(1)}s)`,
  ),
  "",
  "=== STRUCTURAL PATTERN FREQUENCY ===",
  `Rule types      : ${ruleTypes.map(([k, v]) => `${k}=${v}`).join(", ")}`,
  `Target gender   : ${genders.map(([k, v]) => `${k}=${v}`).join(", ")}`,
  `With conditions : ${withConditions} (${pct(withConditions, totalItems)})`,
  `With exceptions : ${withExceptions} (${pct(withExceptions, totalItems)})`,
  `With numeric    : ${withNumeric} (${pct(withNumeric, totalItems)}) [${numericKinds.map(([k, v]) => `${k}:${v}`).join(", ")}]`,
  `With sanction   : ${withSanction} (${pct(withSanction, totalItems)})`,
  `With procedure  : ${withProcedure} (${pct(withProcedure, totalItems)})`,
  "",
  "=== TOP DOMAINS ===",
  ...domains.slice(0, 18).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP 30 TOPICS (BOTTOM-UP) ===",
  ...topics.slice(0, 30).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP RIGHTS SIGNALS ===",
  ...rightsSignals.slice(0, 15).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP SANCTIONS ===",
  ...sanctions.slice(0, 15).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP PROCEDURES ===",
  ...procedures.slice(0, 15).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== TOP VAGUENESS MARKERS ===",
  ...vagueness.slice(0, 15).map(([k, v]) => `  ${k}: ${v}`),
  "",
  "=== UNMATCHED QUOTE SAMPLES (if any) ===",
  ...allItems
    .filter((i) => i.quoteVerification.match === "unmatched")
    .slice(0, 10)
    .map((i) => `  [${i.schoolName}] (${i.topic}) quote=${JSON.stringify(i.quote.slice(0, 100))}`),
  "",
  "=== UNCOVERED LINE SAMPLES ===",
  ...records
    .flatMap((r) => r.stats.uncoveredLineSamples.slice(0, 2).map((l) => `  [${r.schoolName}] ${l}`))
    .slice(0, 15),
];

process.stdout.write(`${out.join("\n")}\n`);
