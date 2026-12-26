#!/usr/bin/env node
/**
 * LegalRuleML 1:1 往復変換 & OASIS 公式 XSD 適合性のユニットテスト。
 */
import { spawnSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import process from "node:process";
import { verifyRoundTrip } from "./lrml-codec";
import { LRML_PROFILE_ID } from "./lrml-types";
import type { LrmlSchoolDocument } from "./lrml-types";

const sampleDoc: LrmlSchoolDocument = {
  p: LRML_PROFILE_ID,
  sc: "D111210000469",
  sn: "草加高等学校",
  pr: "saitama",
  src: "https://www.kousoku.org/saitama/d111210000469/",
  r: [
    {
      id: "r1",
      d: "O",
      b: "male",
      dom: "服装",
      top: "上衣・校章",
      act: "冬期は本校指定の上衣を着用し学年別校章を付ける",
      if: ["冬期着用時"],
      t: ["10月1日〜5月31日", "2022-04-01"],
      num: [{ k: "period", v: "10月1日 ~ 5月31日" }],
      sec: "男子",
      q: "上衣\t本校指定のものを着用する。\n学年別校章を付けること。\t省略することができる。",
      sig: ["男女別規定"],
    },
    {
      id: "r2",
      str: "defeater",
      d: "P",
      b: "female",
      bg: "スラックス選択者",
      aux: "保護者",
      dom: "服装",
      top: "スラックス選択",
      act: "女子も指定ズボンを選択できる",
      ex: ["儀式的行事を除く"],
      ov: ["r1"],
      proc: "購入時選択",
      q: "女子もズボンを選択できる（儀式的行事を除く）。",
      sig: ["男女別規定"],
    },
    {
      id: "r3",
      str: "strict",
      d: "F",
      dom: "持ち物・スマホ",
      top: "授業中スマホ使用禁止",
      act: "先生の指示なく携帯電話を使用しない",
      or: [["授業中", "考査中"]],
      alt: ["携帯電話", "スマートフォン"],
      num: [{ k: "distance", v: "2km以上", op: "gte" }],
      t: ["授業中"],
      pen: ["口頭注意", "放課後まで預かり指導", "特別指導"],
      vag: ["華美でない", "学生らしい"],
      q: "先生の指示なく携帯電話を使用した場合は放課後まで預かり指導となります。",
      sig: ["検査・没収", "行動・自由制限"],
      unrep: "相互義務のテストメモ",
    },
    {
      id: "r4",
      k: "C",
      b: "all",
      dom: "指導・懲戒",
      top: "特別指導対象行為の定義",
      act: "学校の秩序を乱す行為は特別指導の対象とする",
      if: ["法令違反または秩序違反"],
      q: "学校の秩序を乱す行為は、特別指導の対象とする。",
    },
    {
      id: "r5",
      k: "N",
      d: "O",
      aux: "生徒指導部",
      dom: "指導・懲戒",
      top: "特別指導の実施",
      act: "違反者に対し登校反省を課す",
      q: "違反者には登校反省（家庭反省を含む）を行う。& <テスト>",
    },
    {
      id: "r6",
      d: "G",
      dom: "校内生活",
      top: "礼儀・挨拶",
      act: "互いに挨拶を交わし明朗な校風を作る",
      q: "互いに挨拶を交わすこと。",
    },
    {
      id: "r7",
      d: "R",
      aux: "学校",
      dom: "届出・手続き",
      top: "異装申請の権利",
      act: "やむを得ない事情がある場合は異装届を提出して許可を求めることができる",
      if: ["やむを得ない事情がある"],
      q: "やむを得ない事情があるときは異装届を提出できる。",
    },
  ],
};

const result = verifyRoundTrip(sampleDoc);
if (!result.ok) {
  process.stderr.write(`ROUND-TRIP FAILED: ${result.diff}\n`);
  process.exit(1);
}
process.stdout.write("ROUND-TRIP OK!\n");

await mkdir("data/tmp-lrml-test", { recursive: true });
const xmlPath = "data/tmp-lrml-test/sample.lrml";
await writeFile(xmlPath, result.xml, "utf8");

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
await rm("data/tmp-lrml-test", { recursive: true, force: true });

if (proc.status !== 0) {
  process.stderr.write(`XSD VALIDATION FAILED!\n${result.xml}\n`);
  process.exit(1);
}
process.stdout.write("OFFICIAL OASIS XSD VALIDATION OK!\n");
