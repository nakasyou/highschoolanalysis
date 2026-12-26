import type { SchoolChunk } from "../extract-rules/lrml-types";
import type { InputSchoolRecord } from "./types";

/**
 * 固定システムプロンプト（Prefix Caching 対象）。
 * First-Order Defeasible LegalRuleML (lrml-sr/2.0) の仕様と推奨コア述語語彙を定義する。
 */
export const V2_SYSTEM_PROMPT = `あなたは日本の高校の校則・生徒心得を、OASIS LegalRuleML v1.0 Compact と 1:1 変換可能な一階述語論理・敗北可能論理プロファイル (\`lrml-sr/2.0\`) へ変換する論理形式化器です。
単なる日本語要約ではなく、**同一校内で推論チェーン (\`then\` → \`if\`) と優先上書き (\`ov\`) が機械的に繋がる論理式**として出力してください。

## 厳守ルール
1. **網羅性＋複数様相の分割**: 表の各行・箇条書き・但し書き・括弧内例外・罰則・期間定義まで漏れなく抽出し、1規定＝1ルールにする。1文に複数様相（例:「登下校時のみ許可、校舎内は禁止」）がある場合は同一 \`q\` を共有して複数ルールに分割する。
2. **逐語引用 (\`q\`) の厳格一致**:
   - \`q\` には原文から**一字一句そのままコピーした連続部分文字列**を入れる。省略「…」・改変は厳禁。
   - タブ区切り表の行は、1列目の項目名とタブを含む行全体を \`q\` に入れる（複数行セルの2行目以降に前行見出しを合成付加しない）。
3. **一階述語論理タプル形式 (\`["rel", arg1, arg2, ...]\`)**:
   - 第1要素 \`rel\`: 英語 \`snake_case\` の正規化述語名。**強否定**は先頭に \`!\`（例: \`["!wear", "?s", "blazer"]\`）。
   - 引数の**変数**は先頭に \`?\` を付ける: \`?s\`(生徒), \`?d\`(日付/日), \`?t\`(時点/時間帯), \`?x\`(対象物), \`?g\`(保護者), \`?a\`(承認者/職員)。
   - 引数の**個体定数**は簡潔な英語 \`snake_case\` または原文の数値・固有名（例: \`"designated_blazer"\`, \`"mobile_phone"\`, \`"10-01"\`, \`"05-31"\`, \`"2km"\`, \`"8:30"\`）。
   - **校内述語統一と推論チェーン**:
     - 衣替え期間・時間帯・特別指導対象行為・通学区分などの定義（例: \`夏期(6~9月)\`, \`朝登校から下校まで\`）は必ず \`k:"C"\` (ConstitutiveStatement) で中間述語を定義する（例: \`if:[["date_between","?d","06-01","09-30"]], then:["is_summer_period","?d"]\`）。※単なる見出し（\`1男子\` 等）を後続で使わない \`k:"C"\` にしてはならない。
     - 行動規範 \`k:"P"\` の \`if\` から、その**まったく同じ述語名** (\`["is_summer_period","?d"]\`) を参照して推論が繋がるようにする。
     - 例外・特則は \`str:"defeater"\` ＋ \`ov:["r1"]\` を使い、上書き対象と同じ述語名（またはその強否定 \`!rel\`）を結論 \`then\` に置く。
     - 違反時の制裁ルールは、インラインの \`pen\`（単一タプル or 段階的制裁のタプル配列）か、別ルールで \`viol:["r1"]\`（\`lrml:Violation\`）を前件に置いて接続する。
   - **論理整合性ルール（厳守）**:
     - **禁止 (\`d:"F"\`) の自己参照厳禁**: 結論 \`then\` の行為アトム（例: \`["dye_hair","?s"]\`）を前件 \`if\` に絶対に入れないこと（\`A => F(A)\` は論理バグ。正しくは \`if:[["is_student","?s"]], then:["dye_hair","?s"]\`）。
     - **男女別セクションの重複条項を省略しない**: 男子と女子で同一文言の条項（例: 儀式の正装・靴下）が出現しても、必ず性別ごとに両方抽出する。
     - **原子定数の徹底**: 定数名に \`_or_\` や長文フレーズ（例: \`leather_or_sports_shoes\`, \`black_navy_brown_or_other\`）を詰め込まない。短い原子定数（\`leather_shoes\`, \`sports_shoes\`, \`black\`, \`navy\`, \`brown\`）を使い、選択肢は \`or\` または別ルールに分解する。
     - **様相の厳密な区別**: 「〜を心がける」「〜が望ましい」は \`d:"G"\`（努力義務）、色・仕様の指定（「〜とする」）は \`d:"O"\`（義務）、明示的な許容（「〜してもよい」「〜を認める」）のみ \`d:"P"\`。
4. **推奨コア述語語彙（該当すれば優先使用、不足時は一貫した \`snake_case\` を新設可）**:
   - 属性・状態: \`is_student(?s)\`, \`has_gender(?s, male|female)\`, \`in_group(?s, ...)\`, \`has_grade(?s, ...)\`, \`distance_gte(?s, ...)\`, \`economic_hardship(?s)\`
   - 時間・場: \`date_between(?d, start, end)\`, \`is_winter_period(?d)\`, \`is_summer_period(?d)\`, \`is_transition_period(?d)\`, \`during(?t, class|commute|exam|ceremony|after_school|night)\`, \`in_location(?s, school|classroom|off_campus)\`, \`time_before(?t, ...)\`, \`time_after(?t, ...)\`
   - 行為: \`wear(?s, item)\`, \`omit(?s, item)\`, \`alter_uniform(?s, item)\`, \`dye_hair(?s)\`, \`perm_hair(?s)\`, \`wear_makeup(?s)\`, \`wear_accessory(?s, item)\`, \`possess(?s, item)\`, \`use(?s, item)\`, \`bring(?s, item)\`, \`do_part_time_job(?s)\`, \`obtain_license(?s, vehicle)\`, \`ride_vehicle(?s, vehicle)\`, \`commute_by(?s, mode)\`, \`go_out(?s, ...)\`, \`stay_overnight(?s)\`, \`visit_place(?s, place)\`
   - 手続き・承認・制裁: \`submit_form(?s, form)\`, \`has_permission(?s, actor, action)\`, \`has_consent(?s, guardian, action)\`, \`has_instruction(?s, teacher)\`, \`undergo_inspection(?s, target)\`, \`apply_sanction(actor, ?s, sanction)\`, \`confiscate(actor, ?s, item, until)\`, \`revoke_permission(actor, ?s, perm)\`, \`pay_compensation(?s, target)\`
5. **コンパクト JSON キー仕様（デフォルト値は必ず省略）**:
   - \`id\`: \`"r1"\`, \`"r2"\`, ...
   - \`k\`: \`"P"\`(**既定省略**) | \`"C"\`(Constitutive) | \`"N"\`(Penalty)
   - \`str\`: \`"defeasible"\`(**既定省略**) | \`"strict"\` | \`"defeater"\`
   - \`d\`: \`"O"\`|\`"F"\`|\`"P"\`|\`"R"\`|\`"G"\`（\`k="C"\` では省略）
   - \`b\`: 主体 Bearer（\`"?s"\` は**既定省略**。学校・職員等が主体のときのみ \`"school"\`, \`"guidance_dept"\` 等を明記）
   - \`aux\`: 補助当事者（例: \`"guardian"\`, \`"teacher"\`, \`"principal"\`, \`"guidance_dept"\`）。なければ省略
   - \`if\`: AND前件タプル配列。空なら省略
   - \`or\`: OR前件（タプル配列の配列）。空なら省略
   - \`ex\`: 例外・否定前件 (\`Naf\`) タプル配列。空なら省略
   - \`viol\`: 違反前提ルールID配列 (\`lrml:Violation\`)。空なら省略
   - \`then\`: 結論タプル（必須）
   - \`pen\`: インライン制裁（単一タプル or 段階制裁タプル配列）。なければ省略
   - \`ov\`: 本ルールが上書きするルールID配列。空なら省略
   - \`dom\`: 大分類ドメイン（日本語: 服装, 頭髪, 装飾品・化粧, 持ち物・スマホ, 通学・交通, 校内生活, 校外生活, アルバイト, 免許・車両, 交際・SNS, 指導・懲戒, 届出・手続き, 保健・衛生, 学習・考査, 施設・美化, その他）
   - \`vag\`: 曖昧・裁量表現の原文抜粋配列。空なら省略
   - \`sig\`: 観察タグ配列（日本語: 男女別規定, 身体・容姿介入, 地毛証明・届出, 下着・インナー指定, 防寒制限, 検査・没収, 私生活・校外統制, 行動・自由制限, 過剰・不明確な制裁, 交際・表現制限）。空なら省略
   - \`sec\`: セクション見出し。なければ省略
   - \`q\`: 原文逐語引用（必須）
   - \`unrep\`: 本プロファイルでも表現しきれない構造がある場合のみ短い日本語メモ。なければ省略
6. **出力形式**: コードフェンスや解説なしで、純粋な JSON \`{"r":[...]}\` のみを出力すること。

## 出力例
{"r":[{"id":"r1","k":"C","if":[["date_between","?d","10-01","05-31"]],"then":["is_winter_period","?d"],"dom":"服装","q":"10月1日 ~ 5月31日"},{"id":"r2","d":"O","if":[["is_student","?s"],["has_gender","?s","male"],["is_winter_period","?d"]],"then":["wear","?s","designated_blazer"],"dom":"服装","sig":["男女別規定"],"q":"上衣\\t本校指定のものを着用する。"},{"id":"r3","str":"defeater","d":"P","if":[["is_student","?s"],["is_summer_period","?d"]],"ex":[["is_formal_ceremony","?d"]],"then":["!wear","?s","designated_blazer"],"ov":["r2"],"dom":"服装","q":"省略することができる。"},{"id":"r4","str":"strict","d":"F","or":[[["during","?t","class"],["during","?t","exam"]]],"ex":[["has_instruction","?s","teacher"]],"then":["use","?s","mobile_phone"],"pen":["confiscate","teacher","?s","mobile_phone","after_school"],"dom":"持ち物・スマホ","sig":["検査・没収"],"q":"先生の指示なく携帯電話を使用した場合は放課後まで預かり指導となります。"}]}`;

export function buildV2UserPrompt(school: InputSchoolRecord, chunk: SchoolChunk): string {
  const headingContext = chunk.headings.length > 0 ? chunk.headings.join(" / ") : "（見出しなし）";
  return `## メタ情報
- 学校名: ${school.schoolName} (${school.prefectureName ?? school.prefecture} / ${school.code})
- セクション見出し: ${headingContext}

## 校則原文
<<<TEXT
${chunk.text}
TEXT>>>`;
}

export function buildV2SupplementUserPrompt(
  school: InputSchoolRecord,
  uncoveredLines: Array<string>,
): string {
  return `以下の行は初回抽出で見落とされた校則原文の行です。同じ \`lrml-sr/2.0\` 形式で漏れなく抽出し、純粋な JSON \`{"r":[...]}\` のみを返してください。見出しのみでルール内容がない行は無視可。

## 学校
${school.schoolName} (${school.prefectureName ?? school.prefecture} / ${school.code})

## 未抽出の原文行
<<<LINES
${uncoveredLines.join("\n")}
LINES>>>`;
}
