import type { KousokuSchoolRules } from "../../src/lib/scrapers/kousoku-org";

export type RuleType =
  | "prohibition"
  | "obligation"
  | "permission"
  | "conditional_permission"
  | "guideline"
  | "sanction"
  | "procedure"
  | "definition";

export type TargetGender = "all" | "male" | "female" | "gender_asymmetric";

export interface NumericCriterion {
  kind: string;
  raw: string;
}

export interface RawRuleAtom {
  domain: string;
  topic: string;
  rule_type: RuleType | string;
  summary: string;
  target_gender: TargetGender | string;
  target_group?: string | null;
  conditions?: Array<string>;
  exceptions?: Array<string>;
  numeric_criteria?: Array<NumericCriterion>;
  sanction?: string | null;
  procedure_required?: string | null;
  vagueness_markers?: Array<string>;
  rights_signals?: Array<string>;
  section_heading?: string | null;
  quote: string;
}

export type QuoteMatchKind = "exact" | "normalized" | "unmatched";

export interface VerifiedRuleAtom extends RawRuleAtom {
  chunkIndex: number;
  quoteVerification: {
    match: QuoteMatchKind;
    start: number;
    end: number;
  };
}

export interface SchoolChunk {
  index: number;
  headings: Array<string>;
  text: string;
  charStart: number;
  charEnd: number;
}

export interface SchoolExtractionStats {
  chunkCount: number;
  totalItems: number;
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
  durationMs: number;
}

export interface SchoolExtractionRecord {
  schemaVersion: string;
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
  stats: SchoolExtractionStats;
  items: Array<VerifiedRuleAtom>;
}

export type InputSchoolRecord = KousokuSchoolRules;
