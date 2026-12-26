#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import process from "node:process";
import { verifyV2RoundTrip } from "./codec";
import { LRML_V2_PROFILE_ID } from "./types";
import type { LrmlV2Document } from "./types";

const sampleDoc: LrmlV2Document = {
  p: LRML_V2_PROFILE_ID,
  sc: "D111210000469",
  sn: "草加高等学校",
  pr: "saitama",
  src: "https://www.kousoku.org/saitama/d111210000469/",
  r: [
    {
      id: "r1",
      k: "C",
      if: [["date_between", "?d", "10-01", "05-31"]],
      then: ["is_winter_period", "?d"],
      dom: "服装",
      q: "10月1日 ~ 5月31日",
    },
    {
      id: "r2",
      d: "O",
      if: [
        ["is_student", "?s"],
        ["has_gender", "?s", "male"],
        ["is_winter_period", "?d"],
      ],
      then: ["wear", "?s", "designated_blazer"],
      dom: "服装",
      sig: ["男女別規定"],
      sec: "男子",
      q: "上衣\t本校指定のものを着用する。",
    },
    {
      id: "r3",
      str: "defeater",
      d: "P",
      if: [
        ["is_student", "?s"],
        ["is_summer_period", "?d"],
      ],
      ex: [["is_formal_ceremony", "?d"]],
      then: ["!wear", "?s", "designated_blazer"],
      ov: ["r2"],
      dom: "服装",
      q: "省略することができる。",
    },
    {
      id: "r4",
      str: "strict",
      d: "F",
      or: [
        [
          ["during", "?t", "class"],
          ["during", "?t", "exam"],
        ],
      ],
      ex: [["has_instruction", "?s", "teacher"]],
      then: ["use", "?s", "mobile_phone"],
      pen: [
        ["warn", "teacher", "?s"],
        ["confiscate_until_after_school", "teacher", "?s", "mobile_phone"],
      ],
      dom: "持ち物・スマホ",
      sig: ["検査・没収"],
      q: "先生の指示なく携帯電話を使用した場合は放課後まで預かり指導となります。",
    },
    {
      id: "r5",
      d: "O",
      b: "guidance_dept",
      aux: "guardian",
      viol: ["r4"],
      then: ["apply_sanction", "guidance_dept", "?s", "special_guidance"],
      dom: "指導・懲戒",
      q: "違反した場合は特別指導の対象とする。",
    },
  ],
};

const rt = verifyV2RoundTrip(sampleDoc);
if (!rt.ok) {
  process.stderr.write(`V2 ROUND-TRIP FAILED: ${rt.diff}\n`);
  process.exit(1);
}
process.stdout.write("V2 ROUND-TRIP OK!\n");

await mkdir("data/tmp-lrml-v2-test", { recursive: true });
const xmlPath = "data/tmp-lrml-v2-test/sample-v2.lrml";
await writeFile(xmlPath, rt.xml, "utf8");

const proc = spawnSync(
  "java",
  [
    "scripts/extract-rules/ValidateLrml.java",
    "schemas/legalruleml/compact/lrml-compact.xsd",
    xmlPath,
  ],
  { encoding: "utf8" },
);
process.stdout.write(proc.stdout);
if (proc.stderr) {
  process.stderr.write(proc.stderr);
}
await rm("data/tmp-lrml-v2-test", { recursive: true, force: true });

if (proc.status !== 0) {
  process.stderr.write(`V2 XSD FAILED:\n${rt.xml}\n`);
  process.exit(1);
}
process.stdout.write("V2 OFFICIAL OASIS XSD VALIDATION OK!\n");
