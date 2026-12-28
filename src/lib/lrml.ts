import { legalRuleMLV2ToJson } from "../../scripts/extract-rules-v2/codec";
import type {
  LrmlAtomTuple,
  LrmlV2Deontic,
  LrmlV2Document,
  LrmlV2Kind,
  LrmlV2Rule,
} from "../../scripts/extract-rules-v2/types";

export type { LrmlAtomTuple, LrmlV2Deontic, LrmlV2Document, LrmlV2Kind, LrmlV2Rule };

export type LrmlRuleCategory = "O" | "F" | "P" | "R" | "G" | "C" | "N";

export interface LrmlGraphEdge {
  id: string;
  from: string;
  to: string;
  type: "inference" | "override" | "violation";
  label: string;
}

export interface LrmlPredicateEntry {
  name: string;
  producers: Array<string>;
  consumers: Array<string>;
  total: number;
}

export interface LrmlDomainSummary {
  domain: string;
  total: number;
  counts: Record<LrmlRuleCategory, number>;
  vagueCount: number;
  penaltyCount: number;
}

export interface LrmlAnalysis {
  doc: LrmlV2Document;
  ruleMap: Map<string, LrmlV2Rule>;
  edges: Array<LrmlGraphEdge>;
  predicates: Array<LrmlPredicateEntry>;
  domains: Array<LrmlDomainSummary>;
  vagueItems: Array<{ ruleId: string; domain: string; phrase: string; quote: string }>;
  metrics: {
    totalRules: number;
    byCategory: Record<LrmlRuleCategory, number>;
    inferenceEdges: number;
    overrideEdges: number;
    violationEdges: number;
    penaltyRules: number;
    vagueRules: number;
    uniquePredicates: number;
    reusedPredicates: number;
    connectedRuleIds: Set<string>;
  };
}

export interface LrmlApiResponse {
  available: boolean;
  schoolCode: string;
  versions: Array<{ date: string; filename: string }>;
  activeDate: string | null;
  xml: string | null;
}

export const CATEGORY_META: Record<
  LrmlRuleCategory,
  {
    label: string;
    short: string;
    description: string;
    naturalEnding: string;
    color: string;
    bg: string;
  }
> = {
  O: {
    label: "義務",
    short: "O",
    description: "Obligation（〜しなければならない）",
    naturalEnding: "〜しなければならない",
    color: "#1d4ed8",
    bg: "rgba(37, 99, 235, 0.12)",
  },
  F: {
    label: "禁止",
    short: "F",
    description: "Prohibition（〜してはならない）",
    naturalEnding: "〜してはならない",
    color: "#b91c1c",
    bg: "rgba(220, 38, 38, 0.12)",
  },
  P: {
    label: "許可",
    short: "P",
    description: "Permission（〜してよい）",
    naturalEnding: "〜してもよい",
    color: "#047857",
    bg: "rgba(5, 150, 105, 0.12)",
  },
  R: {
    label: "権利",
    short: "R",
    description: "Right（権利）",
    naturalEnding: "権利として認められる",
    color: "#6d28d9",
    bg: "rgba(124, 58, 237, 0.12)",
  },
  G: {
    label: "目標",
    short: "G",
    description: "Goal（努力目標・指針）",
    naturalEnding: "〜することが望ましい",
    color: "#0f766e",
    bg: "rgba(15, 118, 110, 0.12)",
  },
  C: {
    label: "定義",
    short: "C",
    description: "Constitutive（概念・条件の定義）",
    naturalEnding: "〜と定義する",
    color: "#475569",
    bg: "rgba(100, 116, 139, 0.14)",
  },
  N: {
    label: "制裁",
    short: "N",
    description: "Penalty（違反時の処分・指導）",
    naturalEnding: "違反時の指導・処分",
    color: "#b45309",
    bg: "rgba(217, 119, 6, 0.14)",
  },
};

const CONSTANT_JA: Record<string, string> = {
  male: "男子",
  female: "女子",
  boys: "男子",
  girls: "女子",
  winter: "冬期",
  summer: "夏期",
  spring: "春期",
  autumn: "秋期",
  school: "学校",
  teacher: "教員",
  homeroom_teacher: "担任",
  principal: "校長",
  guardian: "保護者",
  parent: "保護者",
  guidance_dept: "生徒指導部",
  bicycle: "自転車",
  bike: "自転車",
  motorcycle: "バイク・原付",
  moped: "原付",
  car: "自動車",
  vehicle: "車両",
  smartphone: "スマホ",
  mobile_phone: "携帯電話",
  phone: "携帯電話・スマホ",
  part_time_job: "アルバイト",
  uniform: "制服",
  winter_uniform: "冬服",
  summer_uniform: "夏服",
  hair: "頭髪",
  campus: "校内",
  on_campus: "校内",
  off_campus: "校外",
  class: "授業",
  exam: "考査",
  test: "テスト",
  ceremony: "式典",
  club: "部活動",
  club_activity: "部活動",
  holiday: "休日",
  vacation: "長期休業",
  long_vacation: "長期休業",
  summer_vacation: "夏休み",
  winter_vacation: "冬休み",
  weekday: "平日",
  commute: "登下校",
  commuting: "登下校",
  driving_school: "自動車学校",
  driver_license: "運転免許",
  license: "免許",
  makeup: "化粧",
  accessory: "装飾品",
  accessories: "装飾品",
  piercing: "ピアス",
  earrings: "ピアス・イヤリング",
  ring: "指輪",
  necklace: "ネックレス",
  bracelet: "ブレスレット",
  badge: "校章",
  school_badge: "校章",
  grade_badge: "学年章",
  warning: "注意・訓戒",
  reprimand: "訓戒",
  suspension: "停学",
  expulsion: "退学",
  confiscation: "一時預かり",
  parent_contact: "保護者連絡",
  guidance: "生徒指導",
  special_guidance: "特別指導",
};

const PREDICATE_JA: Record<string, string> = {
  during: "〜の間",
  commute_by: "通学手段",
  commutes_by: "通学手段",
  commutes_by_bicycle: "自転車通学",
  in_location: "場所",
  do_part_time_job: "アルバイトをする",
  does_part_time_job: "アルバイトをする",
  has_permission: "許可がある",
  obtain_permission: "許可を得る",
  submit_form: "届出を提出する",
  submit_notification: "届出を提出する",
  submit: "提出する",
  submit_to: "提出する",
  use: "使用",
  uses: "使用",
  wear: "着用",
  wearing: "着用",
  wears: "着用",
  obtain_license: "免許取得",
  visit_place: "立入り",
  wear_accessory: "装飾品の着用",
  is_summer_period: "夏期",
  is_summer_uniform_period: "夏服期間",
  is_winter_period: "冬期",
  is_winter_uniform_period: "冬服期間",
  is_transition_period: "移行期間",
  bring: "持ち込み",
  carry: "所持",
  possess: "所持",
  notify: "連絡・届出",
  report_to: "報告",
  report_immediately: "直ちに報告",
  enter: "立入り",
  go_out: "外出",
  going_out: "外出",
  comply_with: "遵守",
  is_late: "遅刻",
  has_consent: "同意がある",
  guardian_consent: "保護者の同意がある",
  parent_consent: "保護者の同意がある",
  maintain: "維持",
  perm_hair: "パーマ",
  dye_hair: "染髪",
  bleach_hair: "脱色",
  omit: "省略",
  stay_overnight: "外泊",
  participate_in: "参加",
  participates_in: "参加",
  wear_makeup: "化粧",
  attach: "着用・装着",
  observe: "遵守",
  attend: "出席",
  smoke: "喫煙",
  avoid: "避ける",
  confiscate: "一時預かり・没収",
  wear_color: "色指定",
  return_home_by: "帰宅時刻",
  apply_sanction: "指導・処分",
  leave_school_by: "下校時刻",
  ride_vehicle: "乗車",
  alter_uniform: "制服の改造",
  is_commuter: "通学生",
  purchase: "購入",
  revoke_permission: "許可の取消し",
  engage_in: "従事",
  greet: "挨拶",
  attends_driving_school: "自動車学校に通う",
  lives_in: "居住",
  bow: "礼",
  is_weekday: "平日",
  intends_to: "希望・予定",
  is_special_guidance_case: "特別指導対象",
  in_group: "所属",
  in_commute_group: "通学区分",
  commuting: "登下校中",
  during_commute: "登下校中",
  on_campus: "校内",
  at_school: "校内",
  in_school: "校内",
  off_campus: "校外",
  outside_school: "校外",
  during_class: "授業中",
  in_class: "授業中",
  ceremony: "式典・行事",
  formal_occasion: "式典・行事",
  medical_reason: "健康・医療上の理由",
  health_reason: "健康・医療上の理由",
  religious_reason: "宗教上の理由",
  natural_hair: "生まれつきの髪質",
  natural_condition: "生まれつきの体質",
  remove: "外す",
};

function humanizeToken(raw: string): string {
  const cleaned = raw.replace(/^\?/, "");
  if (CONSTANT_JA[cleaned]) {
    return CONSTANT_JA[cleaned];
  }
  const parts = cleaned.split("_").filter(Boolean);
  if (parts.length > 1) {
    const mapped = parts.map((p) => CONSTANT_JA[p] ?? p);
    if (mapped.some((m, i) => m !== parts[i])) {
      return mapped.join("・");
    }
  }
  return cleaned.replaceAll("_", " ");
}

export interface NaturalAtomPhrase {
  ja: string;
  raw: string;
}

/**
 * 一階述語論理アトムを日本語の自然な条件・フレーズへ変換する。
 * `is_student(?s)` のような自明な前提は null を返して省略可能にする。
 */
export function atomToNaturalJa(atom: LrmlAtomTuple): NaturalAtomPhrase | null {
  const [rawRel, ...args] = atom;
  const neg = rawRel.startsWith("!");
  const rel = neg ? rawRel.slice(1) : rawRel;
  const nonVarArgs = args.filter((a) => !a.startsWith("?"));
  const raw = formatAtom(atom);

  if (
    rel === "is_student" ||
    rel === "student" ||
    rel === "is_school_student" ||
    rel === "is_enrolled"
  ) {
    return null;
  }

  let phrase: string | null = null;

  if (rel === "has_gender" || rel === "gender") {
    const g = nonVarArgs[0];
    if (g === "male" || g === "boys") phrase = "男子生徒";
    else if (g === "female" || g === "girls") phrase = "女子生徒";
    else if (g) phrase = `${humanizeToken(g)}の生徒`;
  } else if (rel === "has_grade" && nonVarArgs.length > 0) {
    phrase = `${nonVarArgs.map(humanizeToken).join("・")}年生`;
  } else if (rel === "date_between" && nonVarArgs.length >= 2) {
    phrase = `${nonVarArgs[0]}〜${nonVarArgs[1]}`;
  } else if (rel === "time_after" && nonVarArgs.length > 0) {
    phrase = `${nonVarArgs[0]}以降`;
  } else if (rel === "time_before" && nonVarArgs.length > 0) {
    phrase = `${nonVarArgs[0]}以前`;
  } else if ((rel === "during" || rel === "in_location") && nonVarArgs.length > 0) {
    phrase = nonVarArgs.map(humanizeToken).join("・");
  } else if ((rel === "commute_by" || rel === "commutes_by") && nonVarArgs.length > 0) {
    phrase = `${nonVarArgs.map(humanizeToken).join("・")}で通学`;
  } else if ((rel === "wear" || rel === "wearing" || rel === "wears") && nonVarArgs.length > 0) {
    phrase = `${nonVarArgs.map(humanizeToken).join("・")}を着用`;
  } else if ((rel === "use" || rel === "uses") && nonVarArgs.length > 0) {
    phrase = `${nonVarArgs.map(humanizeToken).join("・")}を使用`;
  } else if (rel === "has_permission" || rel === "school_permission" || rel === "permitted") {
    phrase =
      nonVarArgs.length > 0
        ? `${nonVarArgs.map(humanizeToken).join("・")}の許可がある`
        : "学校の許可がある";
  } else if (PREDICATE_JA[rel]) {
    const base = PREDICATE_JA[rel];
    phrase =
      nonVarArgs.length > 0 ? `${base}（${nonVarArgs.map(humanizeToken).join("・")}）` : base;
  } else {
    const label = humanizeToken(rel);
    phrase =
      nonVarArgs.length > 0 ? `${label}（${nonVarArgs.map(humanizeToken).join("・")}）` : label;
  }

  if (!phrase) return null;
  return {
    ja: neg ? `${phrase}ではない` : phrase,
    raw,
  };
}

export function formatActorNatural(actor: string | undefined): string {
  if (!actor || actor === "?s") return "生徒";
  if (actor === "?g") return "保護者";
  if (actor === "school") return "学校";
  if (actor === "teacher") return "教員";
  if (actor === "principal") return "校長";
  if (actor === "guidance_dept") return "生徒指導部";
  return humanizeToken(actor);
}

export const ALL_CATEGORIES: Array<LrmlRuleCategory> = ["O", "F", "P", "R", "G", "C", "N"];

export function getRuleCategory(rule: LrmlV2Rule): LrmlRuleCategory {
  if (rule.k === "C") return "C";
  if (rule.k === "N") return "N";
  return rule.d ?? "O";
}

export function getRulePredicateName(atom: LrmlAtomTuple): string {
  const raw = atom[0] ?? "";
  return raw.startsWith("!") ? raw.slice(1) : raw;
}

export function formatAtom(atom: LrmlAtomTuple): string {
  const [rel, ...args] = atom;
  const neg = rel.startsWith("!");
  const name = neg ? `¬${rel.slice(1)}` : rel;
  if (args.length === 0) return name;
  return `${name}(${args.join(", ")})`;
}

export function formatActor(actor: string | undefined): string {
  if (!actor || actor === "?s") return "生徒 (?s)";
  if (actor === "?g") return "保護者 (?g)";
  if (actor === "school") return "学校";
  if (actor === "teacher") return "教員";
  if (actor === "principal") return "校長";
  if (actor === "guidance_dept") return "生徒指導部";
  return actor;
}

export function formatStrength(str: LrmlV2Rule["str"]): string {
  if (str === "strict") return "厳格 (strict)";
  if (str === "defeater") return "反駁 (defeater)";
  return "覆滅可能 (defeasible)";
}

export function normalizePenalties(pen: LrmlV2Rule["pen"]): Array<LrmlAtomTuple> {
  if (!pen) return [];
  if (Array.isArray(pen[0])) {
    return pen as Array<LrmlAtomTuple>;
  }
  return [pen as LrmlAtomTuple];
}

export function parseAndAnalyzeLrml(xml: string): LrmlAnalysis {
  const doc = legalRuleMLV2ToJson(xml);
  const ruleMap = new Map<string, LrmlV2Rule>();
  for (const r of doc.r) {
    ruleMap.set(r.id, r);
  }

  const byCategory: Record<LrmlRuleCategory, number> = {
    O: 0,
    F: 0,
    P: 0,
    R: 0,
    G: 0,
    C: 0,
    N: 0,
  };

  const predMap = new Map<string, { producers: Set<string>; consumers: Set<string> }>();
  const ensurePred = (name: string) => {
    let entry = predMap.get(name);
    if (!entry) {
      entry = { producers: new Set(), consumers: new Set() };
      predMap.set(name, entry);
    }
    return entry;
  };

  const domainMap = new Map<string, LrmlDomainSummary>();
  const vagueItems: LrmlAnalysis["vagueItems"] = [];
  let penaltyRules = 0;
  let vagueRules = 0;

  for (const rule of doc.r) {
    const cat = getRuleCategory(rule);
    byCategory[cat] += 1;

    const domain = rule.dom || "未分類";
    let dSum = domainMap.get(domain);
    if (!dSum) {
      dSum = {
        domain,
        total: 0,
        counts: { O: 0, F: 0, P: 0, R: 0, G: 0, C: 0, N: 0 },
        vagueCount: 0,
        penaltyCount: 0,
      };
      domainMap.set(domain, dSum);
    }
    dSum.total += 1;
    dSum.counts[cat] += 1;

    const hasPen = Boolean(rule.pen) || rule.k === "N";
    if (hasPen) {
      penaltyRules += 1;
      dSum.penaltyCount += 1;
    }

    if (rule.vag && rule.vag.length > 0) {
      vagueRules += 1;
      dSum.vagueCount += 1;
      for (const phrase of rule.vag) {
        vagueItems.push({ ruleId: rule.id, domain, phrase, quote: rule.q });
      }
    }

    // Track produced predicate (then)
    const thenPred = getRulePredicateName(rule.then);
    if (thenPred) {
      ensurePred(thenPred).producers.add(rule.id);
    }

    // Track consumed predicates (if, or, ex)
    const consumedAtoms: Array<LrmlAtomTuple> = [];
    if (rule.if) consumedAtoms.push(...rule.if);
    if (rule.or) {
      for (const branch of rule.or) consumedAtoms.push(...branch);
    }
    if (rule.ex) consumedAtoms.push(...rule.ex);

    for (const atom of consumedAtoms) {
      const p = getRulePredicateName(atom);
      if (p) ensurePred(p).consumers.add(rule.id);
    }
  }

  // Build edges
  const edges: Array<LrmlGraphEdge> = [];
  const edgeKeys = new Set<string>();
  const addEdge = (from: string, to: string, type: LrmlGraphEdge["type"], label: string) => {
    if (from === to || !ruleMap.has(from) || !ruleMap.has(to)) return;
    const key = `${type}:${from}->${to}:${label}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: key, from, to, type, label });
  };

  // Inference edges: producer of predicate P -> consumer of predicate P
  for (const [predName, entry] of predMap.entries()) {
    // Skip ultra-generic base predicates like is_student to avoid hairball graphs
    if (predName === "is_student" || predName === "student") continue;
    if (entry.producers.size === 0 || entry.consumers.size === 0) continue;
    // Cap fanout for overly broad predicates
    if (entry.producers.size * entry.consumers.size > 40) continue;
    for (const prodId of entry.producers) {
      for (const consId of entry.consumers) {
        addEdge(prodId, consId, "inference", predName);
      }
    }
  }

  // Override & violation edges
  for (const rule of doc.r) {
    if (rule.ov) {
      for (const targetId of rule.ov) {
        addEdge(rule.id, targetId, "override", "上書き");
      }
    }
    if (rule.viol) {
      for (const targetId of rule.viol) {
        addEdge(targetId, rule.id, "violation", "違反");
      }
    }
  }

  const connectedRuleIds = new Set<string>();
  let inferenceEdges = 0;
  let overrideEdges = 0;
  let violationEdges = 0;
  for (const e of edges) {
    connectedRuleIds.add(e.from);
    connectedRuleIds.add(e.to);
    if (e.type === "inference") inferenceEdges += 1;
    else if (e.type === "override") overrideEdges += 1;
    else if (e.type === "violation") violationEdges += 1;
  }

  const predicates: Array<LrmlPredicateEntry> = Array.from(predMap.entries())
    .map(([name, entry]) => ({
      name,
      producers: Array.from(entry.producers),
      consumers: Array.from(entry.consumers),
      total: entry.producers.size + entry.consumers.size,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const reusedPredicates = predicates.filter((p) => p.total >= 2).length;

  const domains = Array.from(domainMap.values()).sort((a, b) => b.total - a.total);

  return {
    doc,
    ruleMap,
    edges,
    predicates,
    domains,
    vagueItems,
    metrics: {
      totalRules: doc.r.length,
      byCategory,
      inferenceEdges,
      overrideEdges,
      violationEdges,
      penaltyRules,
      vagueRules,
      uniquePredicates: predicates.length,
      reusedPredicates,
      connectedRuleIds,
    },
  };
}
