import type { KousokuSchoolRules } from "../../src/lib/scrapers/kousoku-org";

export const LRML_V2_PROFILE_ID = "lrml-sr/2.0";
export const LRML_V2_SR_NS = "https://highschoolanalysis.local/lrml-sr/2.0#";
export const LRML_NS = "http://docs.oasis-open.org/legalruleml/ns/v1.0/";
export const RULEML_NS = "http://ruleml.org/spec";
export const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";
export const XS_NS = "http://www.w3.org/2001/XMLSchema";

export type LrmlV2Kind = "P" | "C" | "N";
export type LrmlV2Strength = "strict" | "defeasible" | "defeater";
export type LrmlV2Deontic = "O" | "F" | "P" | "R" | "G";

/**
 * 一階述語論理アトムのコンパクトタプル表現:
 *   ["rel", term1, term2, ...]
 * - rel が "!" で始まる場合は強否定 <ruleml:Neg><ruleml:Atom>...</ruleml:Atom></ruleml:Neg>
 * - term が "?" で始まる場合は変数 <ruleml:Var>s</ruleml:Var>
 * - それ以外の term は個体定数 <ruleml:Ind>...</ruleml:Ind>
 */
export type LrmlAtomTuple = [string, ...Array<string>];

export interface LrmlV2Rule {
  /** 文書内一意の NCName ID (例: "r1", "r2") */
  id: string;
  /** Statement種別: P(Prescriptive, 既定省略) | C(Constitutive) | N(Penalty) */
  k?: LrmlV2Kind;
  /** 強度: strict | defeasible(既定省略) | defeater */
  str?: LrmlV2Strength;
  /** 義務様相 (k=P/Nで必須, k=Cでは省略): O | F | P | R | G */
  d?: LrmlV2Deontic;
  /** 規範の主体 Bearer (既定 "?s" は省略。例: "?s", "?g", "school") */
  b?: string;
  /** 補助当事者 AuxiliaryParty (例: "?g", "teacher", "principal", "guidance_dept") */
  aux?: string;
  /** AND 前件アトム群 (ruleml:if) */
  if?: Array<LrmlAtomTuple>;
  /** OR 前件群 (ruleml:Or inside ruleml:if) */
  or?: Array<Array<LrmlAtomTuple>>;
  /** 例外・否定前件群 (ruleml:Naf inside ruleml:if) */
  ex?: Array<LrmlAtomTuple>;
  /** 違反前提 (lrml:Violation keyref="#rX" inside ruleml:if) */
  viol?: Array<string>;
  /** 結論アトム (必須): ["rel", "?s", ...] */
  then: LrmlAtomTuple;
  /** インライン制裁: 単一アトム or 段階的制裁のアトム配列 (PenaltyStatement[+SuborderList] + ReparationStatement) */
  pen?: LrmlAtomTuple | Array<LrmlAtomTuple>;
  /** 本ルールが優先して上書きするルールID群 (OverrideStatement) */
  ov?: Array<string>;
  /** 大分類ドメイン (例: "服装", "頭髪", "持ち物・スマホ") */
  dom: string;
  /** 曖昧・裁量表現の原文抜粋 */
  vag?: Array<string>;
  /** 分析用観察シグナル (日本語) */
  sig?: Array<string>;
  /** 原文セクション見出し */
  sec?: string;
  /** 必須: 原文からの完全逐語引用 */
  q: string;
  /** プロファイル表現限界メモ (lrml:Comment) */
  unrep?: string;
}

export interface LrmlV2Document {
  p: typeof LRML_V2_PROFILE_ID;
  sc: string;
  sn: string;
  pr: string;
  src: string;
  r: Array<LrmlV2Rule>;
}

export type QuoteMatchKind = "exact" | "normalized" | "unmatched";

export interface RuleQuoteAudit {
  id: string;
  chunkIndex: number;
  match: QuoteMatchKind;
  start: number;
  end: number;
}

export interface LogicalStructureMetrics {
  rulesWithVar: number;
  varUsageRate: number;
  uniquePredicates: number;
  reusedPredicates: number;
  predicateReuseRate: number;
  /** あるルールの then 述語が別ルールの if/or/ex に現れる推論チェーン本数 */
  inferenceChainEdges: number;
  /** 少なくとも1つの推論チェーンに参加しているルール数 */
  chainedRules: number;
  overrideLinks: number;
  reparationLinks: number;
  violationLinks: number;
  /** 禁止ルールの自己参照 (A => F(A)) 件数 — 0 が理想 */
  selfRefProhibitions: number;
  /** _or_ や 40文字超の肥大定数件数 — 0 が理想 */
  compoundOrConstants: number;
  /** 後続ルールから未参照の ConstitutiveStatement 件数 */
  unusedConstitutives: number;
}

export interface LrmlV2SchoolStats {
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
  logic: LogicalStructureMetrics;
  durationMs: number;
}

export interface LrmlV2ExtractionRecord {
  profile: typeof LRML_V2_PROFILE_ID;
  schoolCode: string;
  schoolName: string;
  prefecture: string;
  prefectureName: string | null;
  url: string;
  model: string;
  variant: string;
  extractedAt: string;
  stats: LrmlV2SchoolStats;
  doc: LrmlV2Document;
  quoteAudit: Array<RuleQuoteAudit>;
}

export type InputSchoolRecord = KousokuSchoolRules;
