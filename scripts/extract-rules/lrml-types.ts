import type { KousokuSchoolRules } from "../../src/lib/scrapers/kousoku-org";

export const LRML_PROFILE_ID = "lrml-sr/1.1";
export const LRML_SR_NS = "https://highschoolanalysis.local/lrml-sr/1.1#";
export const LRML_NS = "http://docs.oasis-open.org/legalruleml/ns/v1.0/";
export const RULEML_NS = "http://ruleml.org/spec";
export const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
export const XS_NS = "http://www.w3.org/2001/XMLSchema";

export type LrmlStatementKind = "P" | "C" | "N";
export type LrmlStrength = "strict" | "defeasible" | "defeater";
export type LrmlDeontic = "O" | "F" | "P" | "R" | "G";
export type LrmlBearerGender = "all" | "male" | "female" | "gender_asymmetric";

export interface LrmlNumeric {
  /** time | period | distance | duration | count | size | grade | other */
  k: string;
  /** 原文の数値表現 (例: "11月〜4月", "8時30分", "2km以上") */
  v: string;
  /** 比較演算子・範囲 (省略可): eq | lt | lte | gt | gte | range */
  op?: "eq" | "lt" | "lte" | "gt" | "gte" | "range";
}

/**
 * LegalRuleML v1.0 Compact XML と 1:1 決定的に往復変換できるコンパクト JSON ルール表現。
 * トークン節約のためデフォルト値は省略する:
 * - k 省略時 = "P" (PrescriptiveStatement)
 * - str 省略時 = "defeasible"
 * - b 省略時 = "all"
 * - 空配列・未指定フィールドは省略
 */
export interface LrmlCompactRule {
  /** 文書内一意の NCName ID (例: "r1", "r2") */
  id: string;
  /** Statement種別: P(Prescriptive, 既定) | C(Constitutive) | N(Penalty) */
  k?: LrmlStatementKind;
  /** ルール強度: strict | defeasible(既定) | defeater */
  str?: LrmlStrength;
  /** 義務様相 (k=P/Nで必須, k=Cでは省略): O(義務) | F(禁止) | P(許可) | R(権利) | G(努力義務/訓示) */
  d?: LrmlDeontic;
  /** 適用対象の性別区分: all(既定) | male | female | gender_asymmetric */
  b?: LrmlBearerGender;
  /** 適用対象の限定グループ (例: "自転車通学者", "3年生", "定時制") */
  bg?: string;
  /** 補助当事者 AuxiliaryParty (例: "保護者", "担任", "生徒指導部", "学校長") */
  aux?: string;
  /** 大分類ドメイン (例: "服装", "頭髪", "持ち物・スマホ", "指導・懲戒") */
  dom: string;
  /** 具体的な論点 / 述語名 (例: "スカート丈", "地毛届出") */
  top: string;
  /** 正規化された行為・状態・定義の要約 */
  act: string;
  /** 適用条件 (ruleml:if の正の AND リテラル群) */
  if?: Array<string>;
  /** 選言適用条件 (ruleml:if の ruleml:Or 群: 各サブ配列が A または B または ...) */
  or?: Array<Array<string>>;
  /** 例外・但し書き (ruleml:if の ruleml:Naf リテラル群) */
  ex?: Array<string>;
  /** 許可・指定の選択肢列挙 (例: ["短靴", "運動靴"], ["白", "黒", "紺"]) */
  alt?: Array<string>;
  /** 時間的適用 (ISO YYYY-MM-DD は lrml:Times/TemporalCharacteristics、季節・時間帯等は ruleml:if sr:time) */
  t?: Array<string>;
  /** 数値基準 */
  num?: Array<LrmlNumeric>;
  /** 必要な手続き・届出・承認・検査 */
  proc?: string;
  /** 違反時の制裁・指導措置 (単一文字列 or 段階的制裁の順序配列 -> PenaltyStatement[+SuborderList] + ReparationStatement) */
  pen?: string | Array<string>;
  /** 本ルールが優先して上書きするルール ID 配列 (OverrideStatement を生成) */
  ov?: Array<string>;
  /** 曖昧・裁量表現の原文抜粋 */
  vag?: Array<string>;
  /** 将来の問題校則分析向け観察タグ (日本語) */
  sig?: Array<string>;
  /** 原文のセクション見出し */
  sec?: string;
  /** 必須: 原文からの完全逐語引用 */
  q: string;
  /** プロファイルで忠実に表現しきれなかったパターンのメモ (lrml:Comment に保持し拡張提案として集計) */
  unrep?: string;
}

/**
 * 1校分の LegalRuleML 文書に対応するコンパクト JSON プロファイル。
 */
export interface LrmlSchoolDocument {
  /** プロファイル識別子 */
  p: typeof LRML_PROFILE_ID;
  /** 学校コード (例: "D111210000469") */
  sc: string;
  /** 学校名 */
  sn: string;
  /** 都道府県スラッグ (例: "saitama") */
  pr: string;
  /** 出典URL */
  src: string;
  /** 抽出されたステートメント一覧 */
  r: Array<LrmlCompactRule>;
}

export type QuoteMatchKind = "exact" | "normalized" | "unmatched";

export interface SchoolChunk {
  index: number;
  headings: Array<string>;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface RuleQuoteAudit {
  id: string;
  chunkIndex: number;
  match: QuoteMatchKind;
  start: number;
  end: number;
}

export interface LrmlSchoolStats {
  chunkCount: number;
  totalRules: number;
  exactQuoteCount: number;
  normalizedQuoteCount: number;
  unmatchedQuoteCount: number;
  exactQuoteRate: number;
  verifiedQuoteRate: number;
  rawCharTotal: number;
  rawCharCovered: number;
  rawCharCoverage: number;
  substantiveCharTotal: number;
  substantiveCharCovered: number;
  substantiveCharCoverage: number;
  substantiveLineTotal: number;
  substantiveLineCovered: number;
  substantiveLineCoverage: number;
  uncoveredLineSamples: Array<string>;
  roundTripOk: boolean;
  roundTripDiff: string | null;
  xsdValid: boolean | null;
  xsdError: string | null;
  unrepCount: number;
  durationMs: number;
}

export interface LrmlExtractionRecord {
  profile: typeof LRML_PROFILE_ID;
  schoolCode: string;
  schoolName: string;
  prefecture: string;
  prefectureName: string | null;
  url: string;
  publishedAt: string | null;
  modifiedAt: string | null;
  model: string;
  variant: string;
  extractedAt: string;
  stats: LrmlSchoolStats;
  /** LegalRuleML 1:1 対応コンパクト JSON 文書 */
  doc: LrmlSchoolDocument;
  /** 各ルールの逐語引用検証オフセット情報（文書外メタデータ） */
  quoteAudit: Array<RuleQuoteAudit>;
}

export type InputSchoolRecord = KousokuSchoolRules;
