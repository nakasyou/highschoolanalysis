#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import process from "node:process";
import type { LrmlV2ExtractionRecord } from "./types";

const filePath = process.argv[2] ?? "data/pilot/lrml-v2-pilot-5.jsonl";
const content = await readFile(filePath, "utf8");
function isV2Record(value: unknown): value is LrmlV2ExtractionRecord {
  return Boolean(value && typeof value === "object" && "schoolCode" in value && "stats" in value);
}

const records: Array<LrmlV2ExtractionRecord> = [];
for (const l of content.split("\n")) {
  if (!l.trim()) {
    continue;
  }
  const parsed: unknown = JSON.parse(l);
  if (isV2Record(parsed)) {
    records.push(parsed);
  }
}

const totalRules = records.reduce((a, r) => a + r.stats.totalRules, 0);
const totalExact = records.reduce((a, r) => a + r.stats.exactQuoteCount, 0);
const totalNorm = records.reduce((a, r) => a + r.stats.normalizedQuoteCount, 0);
const totalSubChars = records.reduce((a, r) => a + r.stats.substantiveCharTotal, 0);
const totalSubCov = records.reduce((a, r) => a + r.stats.substantiveCharCovered, 0);
const totalSubLines = records.reduce((a, r) => a + r.stats.substantiveLineTotal, 0);
const totalSubLineCov = records.reduce((a, r) => a + r.stats.substantiveLineCovered, 0);
const rtOk = records.filter((r) => r.stats.roundTripOk).length;
const xsdOk = records.filter((r) => r.stats.xsdValid === true).length;
const totalVarRules = records.reduce((a, r) => a + r.stats.logic.rulesWithVar, 0);
const totalChains = records.reduce((a, r) => a + r.stats.logic.inferenceChainEdges, 0);
const totalChainedRules = records.reduce((a, r) => a + r.stats.logic.chainedRules, 0);
const totalOv = records.reduce((a, r) => a + r.stats.logic.overrideLinks, 0);
const totalRep = records.reduce((a, r) => a + r.stats.logic.reparationLinks, 0);
const totalViol = records.reduce((a, r) => a + r.stats.logic.violationLinks, 0);
const totalSelfRef = records.reduce((a, r) => a + r.stats.logic.selfRefProhibitions, 0);
const totalCompOr = records.reduce((a, r) => a + r.stats.logic.compoundOrConstants, 0);
const totalUnusedC = records.reduce((a, r) => a + r.stats.logic.unusedConstitutives, 0);
const totalUnrep = records.reduce((a, r) => a + r.stats.unrepCount, 0);

const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "0.0%");

process.stdout.write(
  [
    `=== LRML-SR/2.0 PILOT ANALYSIS (${records.length} schools) ===`,
    `Total rules            : ${totalRules} (mean ${(totalRules / Math.max(1, records.length)).toFixed(1)}/school)`,
    `Quote exact / verified : ${totalExact}/${totalRules} (${pct(totalExact, totalRules)}) / ${totalExact + totalNorm}/${totalRules} (${pct(totalExact + totalNorm, totalRules)})`,
    `Substantive char / line: ${pct(totalSubCov, totalSubChars)} / ${pct(totalSubLineCov, totalSubLines)}`,
    `Round-trip / OASIS XSD : ${rtOk}/${records.length} (${pct(rtOk, records.length)}) / ${xsdOk}/${records.length} (${pct(xsdOk, records.length)})`,
    `Unrepresentable notes  : ${totalUnrep}/${totalRules} (${pct(totalUnrep, totalRules)})`,
    "",
    "=== LOGICAL STRUCTURE QUALITY ===",
    `Rules using <Var> (?s) : ${totalVarRules}/${totalRules} (${pct(totalVarRules, totalRules)})`,
    `then->if chain edges   : ${totalChains} edges (${totalChainedRules}/${totalRules} rules chained = ${pct(totalChainedRules, totalRules)})`,
    `Override / Rep / Viol  : ov=${totalOv}, rep=${totalRep}, viol=${totalViol}`,
    `Logical lints (0=best) : selfRefF=${totalSelfRef}, compoundOrConst=${totalCompOr}, unusedC=${totalUnusedC}`,
    "",
    "=== PER-SCHOOL BREAKDOWN ===",
    ...records.map(
      (r) =>
        `${r.schoolCode} ${r.schoolName} | rules=${r.stats.totalRules} exact=${pct(r.stats.exactQuoteCount, r.stats.totalRules)} var=${pct(r.stats.logic.rulesWithVar, r.stats.totalRules)} chains=${r.stats.logic.inferenceChainEdges} ov=${r.stats.logic.overrideLinks} lint(selfRefF=${r.stats.logic.selfRefProhibitions},orConst=${r.stats.logic.compoundOrConstants},unusedC=${r.stats.logic.unusedConstitutives}) rt=${r.stats.roundTripOk ? "OK" : "FAIL"} xsd=${r.stats.xsdValid ? "OK" : "FAIL"}`,
    ),
  ].join("\n") + "\n",
);
