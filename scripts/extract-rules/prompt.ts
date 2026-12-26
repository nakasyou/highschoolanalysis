import type { InputSchoolRecord, SchoolChunk } from "./types";

export function buildExtractionPrompt(school: InputSchoolRecord, chunk: SchoolChunk): string {
  const headingContext = chunk.headings.length > 0 ? chunk.headings.join(" / ") : "（見出しなし）";

  return `あなたは日本の高校の校則・生徒心得を網羅的に分析する構造化データ抽出器です。
以下の校則テキスト断片から、含まれる**すべての校則要素・規定・条件・例外・男女別規定・数値基準・手続き・制裁**を漏れなく抽出し、JSONのみを返してください。

## 厳守ルール
1. **網羅性最優先**: 表の各行・箇条書きの各項目・但し書き・括弧内の例外・罰則まで1つも落とさず、意味のある最小単位（1規定＝1要素）に分解して抽出してください。抽象的な礼儀・心がけ・期間定義も \`guideline\` や \`definition\` として抽出してください。
2. **逐語引用 (\`quote\`) の厳格一致**:
   - 各要素の \`quote\` には、下記「校則原文」から**一字一句そのままコピーした連続部分文字列**を入れてください。
   - 省略記号「…」での切り詰め、句読点やスペースの改変、言い換えは厳禁です。
   - 表の行（タブ区切り）を引用する場合は、セルの値だけを切り取らず、**必ず1列目の項目名とタブを含む行全体**を \`quote\` に入れてください（例: \`ネクタイ\t本校指定のものを着用する。\t着用しない。\`）。
   - 原文中の実質的なルール文がほぼすべて何らかの要素の \`quote\` で覆われるようにしてください。
3. **ボトムアップ分類 (固定スキーマに無理に押し込めない)**:
   - \`domain\`: 大分類（例: 服装, 頭髪, 装飾品・化粧, 持ち物・スマホ, 通学・交通, 校内生活, 校外生活, アルバイト, 免許・車両, 交際・SNS, 指導・懲戒, 届出・手続き, 保健・衛生, 学習・考査, 施設・美化, その他）
   - \`topic\`: 具体的な論点名を原文に即して自由記述（例: スカート丈, スラックス選択, 下着・インナー色, 地毛届出, ツーブロック, 眉毛加工, ひざかけ, 防寒着着用期間, 授業中スマホ預かり, 制服忘れ再登校指導, 打ち上げ禁止, 保健室利用制限, 自転車任意保険, 赤態度 など）
   - \`rule_type\`: **必ず以下の8つの英語キーのいずれか1つのみを使用**（日本語表記は禁止）:
     - \`prohibition\` (禁止・不可)
     - \`obligation\` (義務・強制・指定)
     - \`permission\` (許可・自由)
     - \`conditional_permission\` (条件付き許可・届出制・許可制)
     - \`guideline\` (努力義務・心がけ・訓示)
     - \`sanction\` (制裁・特別指導・預かり・没収・再登校・許可取消・弁償)
     - \`procedure\` (届出・申請手続き・所持品/容儀検査)
     - \`definition\` (期間区分・定義・基本方針)
   - \`target_gender\`: \`all\` | \`male\` | \`female\` | \`gender_asymmetric\`（男女で規定内容が異なる・片方のみ規定がある場合は該当する性別、または比較対照される場合は \`gender_asymmetric\`）
   - \`target_group\`: 対象限定がある場合のみ文字列（例: "自転車通学者", "3年2月以降の進路決定者", "定時制"）、なければ null
   - \`conditions\`: 適用条件の配列（例: ["11月〜4月", "ブレザー着用時", "通学距離2km以上"]）
   - \`exceptions\`: 例外・但し書きの配列（例: ["儀式的行事を除く", "保護者同伴の場合を除く"]）
   - \`numeric_criteria\`: 時刻・期間・距離・長さ・回数・学年等の数値基準の配列 \`[{"kind":"time|period|distance|duration|count|size|grade|other","raw":"原文表記"}]\`
   - \`sanction\`: 違反時の制裁・指導措置が書かれていれば簡潔に（例: "特別指導", "放課後まで預かり指導", "再登校指導"）、なければ null
   - \`procedure_required\`: 必要な届出・承認・検査があれば簡潔に（例: "異装届・担任許可", "保護者承諾・アルバイト届", "授業中チェック"）、なければ null
   - \`vagueness_markers\`: 主観的・曖昧な表現があれば原文のまま抽出（例: ["高校生らしく", "華美でない", "品位を保つ", "不健全な場所"]）
   - \`rights_signals\`: 将来の問題校則分析に役立つ観察タグを該当時のみ**日本語で**付与（例: "男女別規定", "身体・容姿介入", "地毛証明・届出", "下着・インナー指定", "防寒制限", "検査・没収", "私生活・校外統制", "行動・自由制限", "過剰・不明確な制裁", "交際・表現制限"）。英語キー不可、該当なしは []
   - \`section_heading\`: 原文の該当セクション見出し（なければ null）
4. **出力形式**: マークダウンのコードフェンス (\`\`\`) や前置き・解説は一切付けず、純粋な JSON オブジェクト1つのみを出力してください。

## 出力JSON形式
{"items":[{"domain":"...","topic":"...","rule_type":"...","summary":"...","target_gender":"all","target_group":null,"conditions":[],"exceptions":[],"numeric_criteria":[],"sanction":null,"procedure_required":null,"vagueness_markers":[],"rights_signals":[],"section_heading":null,"quote":"原文からの完全逐語引用"}]}

## メタ情報
- 学校名: ${school.schoolName} (${school.prefectureName ?? school.prefecture} / ${school.code})
- セクション見出し: ${headingContext}

## 校則原文
<<<TEXT
${chunk.text}
TEXT>>>`;
}

export function buildCoverageSupplementPrompt(
  school: InputSchoolRecord,
  uncoveredLines: Array<string>,
): string {
  return `あなたは日本の高校の校則データ抽出の補完担当です。
以下の行は初回抽出で見落とされた校則原文の行です。各行に含まれるルール・規定・条件・例外・制裁・手続きを漏れなく抽出し、純粋な JSON のみを返してください。

## 厳守ルール
- \`quote\` には以下の各行から**一字一句そのままコピーした連続部分文字列**（表の行なら1列目とタブを含む行全体）を入れてください。改変や「…」省略は厳禁です。
- \`rule_type\` は必ず英語8種（\`prohibition\`, \`obligation\`, \`permission\`, \`conditional_permission\`, \`guideline\`, \`sanction\`, \`procedure\`, \`definition\`）のいずれかにしてください。
- 見出しだけでルール内容がない行や、単なる前置き文は無視して構いません。
- 出力はコードフェンスなしの純粋な JSON オブジェクト \`{"items":[...]}\` のみ。スキーマは前回と同じ（\`domain\`, \`topic\`, \`rule_type\`, \`summary\`, \`target_gender\`, \`target_group\`, \`conditions\`, \`exceptions\`, \`numeric_criteria\`, \`sanction\`, \`procedure_required\`, \`vagueness_markers\`, \`rights_signals\`, \`section_heading\`, \`quote\`）。

## 学校
${school.schoolName} (${school.prefectureName ?? school.prefecture} / ${school.code})

## 未抽出の原文行
<<<LINES
${uncoveredLines.join("\n")}
LINES>>>`;
}
