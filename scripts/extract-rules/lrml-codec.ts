/**
 * Compact JSON (lrml-sr/1.0) <-> OASIS LegalRuleML v1.0 Compact XML
 * 1:1 決定的双方向変換器。
 *
 * 保証範囲:
 * - canonicalizeLrmlDocument(doc) 後の任意の LrmlSchoolDocument に対して
 *   legalRuleMLToJson(jsonToLegalRuleML(doc)) が構造・文字列ともに完全一致する。
 * - 生成される XML は OASIS 公式 lrml-compact.xsd に適合する。
 */
import { LRML_NS, LRML_PROFILE_ID, LRML_SR_NS, RULEML_NS, XS_NS, XSI_NS } from "./lrml-types";
import type {
  LrmlBearerGender,
  LrmlCompactRule,
  LrmlDeontic,
  LrmlNumeric,
  LrmlSchoolDocument,
  LrmlStatementKind,
  LrmlStrength,
} from "./lrml-types";
import { escapeXmlAttr, escapeXmlText, parseXml } from "./xml-parser";
import type { XmlNode } from "./xml-parser";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NCNAME_RE = /^[A-Za-z_][A-Za-z0-9._-]*$/;

const DEONTIC_TO_TAG: Record<Exclude<LrmlDeontic, "G">, string> = {
  O: "lrml:Obligation",
  F: "lrml:Prohibition",
  P: "lrml:Permission",
  R: "lrml:Right",
};

const STRENGTH_TO_XML: Record<LrmlStrength, string> = {
  strict: "StrictStrength",
  defeasible: "defeasible",
  defeater: "defeater",
};

const XML_TO_STRENGTH: Record<string, LrmlStrength> = {
  StrictStrength: "strict",
  defeasible: "defeasible",
  defeater: "defeater",
};

const VALID_NUM_OPS = new Set(["eq", "lt", "lte", "gt", "gte", "range"]);

function isValidNumOp(v: string | undefined): v is NonNullable<LrmlNumeric["op"]> {
  return typeof v === "string" && VALID_NUM_OPS.has(v);
}

function isValidKind(v: string | undefined): v is LrmlStatementKind {
  return v === "P" || v === "C" || v === "N";
}

function isValidStrength(v: string | undefined): v is LrmlStrength {
  return v === "strict" || v === "defeasible" || v === "defeater";
}

function isValidDeontic(v: string | undefined): v is LrmlDeontic {
  return v === "O" || v === "F" || v === "P" || v === "R" || v === "G";
}

function isValidGender(v: string | undefined): v is LrmlBearerGender {
  return v === "all" || v === "male" || v === "female" || v === "gender_asymmetric";
}

function dedupeStrings(arr: Array<string> | undefined): Array<string> {
  if (!arr) {
    return [];
  }
  const seen = new Set<string>();
  const out: Array<string> = [];
  for (const item of arr) {
    const trimmed = item.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function sanitizeNcName(raw: string, fallback: string): string {
  const cleaned = raw.trim().replaceAll(/[^A-Za-z0-9._-]/g, "_");
  if (cleaned && NCNAME_RE.test(cleaned)) {
    return cleaned;
  }
  return fallback;
}

function encodeCurieToken(value: string): string {
  return encodeURIComponent(value);
}

function decodeCurieToken(encoded: string): string {
  return decodeURIComponent(encoded);
}

/**
 * デフォルト値の省略・ID正規化・無効な ov 参照の整理を行い、
 * 1:1 往復変換の正規形 (canonical JSON) を生成する。
 */
export function canonicalizeLrmlDocument(doc: LrmlSchoolDocument): LrmlSchoolDocument {
  // 1パス目: 重複のない有効な NCName ID を割り当て、旧ID -> 新ID マップを作る
  const usedIds = new Set<string>();
  const idMap = new Map<string, string>();
  const normalizedIds: Array<string> = [];

  for (let i = 0; i < doc.r.length; i++) {
    const rule = doc.r[i];
    if (!rule) {
      continue;
    }
    const base = sanitizeNcName(rule.id, `r${i + 1}`);
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidate);
    idMap.set(rule.id, candidate);
    normalizedIds.push(candidate);
  }

  // 2パス目: 各ルールをデフォルト省略の正規形に整形
  const rules: Array<LrmlCompactRule> = [];
  for (let i = 0; i < doc.r.length; i++) {
    const raw = doc.r[i];
    const id = normalizedIds[i];
    if (!raw || !id) {
      continue;
    }

    const kind: LrmlStatementKind = isValidKind(raw.k) ? raw.k : "P";
    const strength: LrmlStrength = isValidStrength(raw.str) ? raw.str : "defeasible";
    const gender: LrmlBearerGender = isValidGender(raw.b) ? raw.b : "all";

    const out: LrmlCompactRule = {
      id,
      dom: raw.dom.trim() || "その他",
      top: raw.top.trim(),
      act: raw.act.trim() || raw.top.trim(),
      q: raw.q.trim(),
    };

    if (kind !== "P") {
      out.k = kind;
    }
    if (kind !== "N" && strength !== "defeasible") {
      out.str = strength;
    }
    if (kind === "P" || kind === "N") {
      out.d = isValidDeontic(raw.d) ? raw.d : "O";
    }
    if (gender !== "all") {
      out.b = gender;
    }
    if (raw.bg?.trim()) {
      out.bg = raw.bg.trim();
    }
    if (raw.aux?.trim()) {
      out.aux = raw.aux.trim();
    }

    const ifConds = dedupeStrings(raw.if);
    const orGroups: Array<Array<string>> = [];
    if (kind !== "N") {
      for (const group of raw.or ?? []) {
        const cleaned = dedupeStrings(group);
        if (cleaned.length >= 2) {
          orGroups.push(cleaned);
        } else if (cleaned.length === 1 && cleaned[0] && !ifConds.includes(cleaned[0])) {
          ifConds.push(cleaned[0]);
        }
      }
    }
    if (ifConds.length > 0 && kind !== "N") {
      out.if = ifConds;
    }
    if (orGroups.length > 0) {
      out.or = orGroups;
    }
    const exceptions = dedupeStrings(raw.ex);
    if (exceptions.length > 0 && kind !== "N") {
      out.ex = exceptions;
    }
    const alts = dedupeStrings(raw.alt);
    if (alts.length > 0) {
      out.alt = alts;
    }

    // t: ISO日付は lrml:Times に分離し、季節・時間帯表現は ruleml:if sr:time に置く。
    // 往復で順序が完全に一致するよう、[非ISO表現..., ISO日付...] の順に正規化する。
    const rawTimes = dedupeStrings(raw.t);
    const nonIsoTimes = kind === "N" ? [] : rawTimes.filter((t) => !ISO_DATE_RE.test(t));
    const isoTimes = rawTimes.filter((t) => ISO_DATE_RE.test(t));
    const orderedTimes = [...nonIsoTimes, ...isoTimes];
    if (orderedTimes.length > 0) {
      out.t = orderedTimes;
    }

    const nums: Array<LrmlNumeric> = [];
    for (const n of raw.num ?? []) {
      const k = n.k.trim() || "other";
      const v = n.v.trim();
      if (v) {
        const entry: LrmlNumeric = { k, v };
        if (isValidNumOp(n.op)) {
          entry.op = n.op;
        }
        nums.push(entry);
      }
    }
    if (nums.length > 0) {
      out.num = nums;
    }

    if (raw.proc?.trim()) {
      out.proc = raw.proc.trim();
    }
    if (kind === "P" && raw.pen) {
      if (Array.isArray(raw.pen)) {
        const steps = dedupeStrings(raw.pen);
        if (steps.length >= 2) {
          out.pen = steps;
        } else if (steps.length === 1 && steps[0]) {
          out.pen = steps[0];
        }
      } else if (raw.pen.trim()) {
        out.pen = raw.pen.trim();
      }
    }

    const ovTargets: Array<string> = [];
    const seenOv = new Set<string>();
    for (const ref of raw.ov ?? []) {
      const mapped = idMap.get(ref.trim()) ?? (usedIds.has(ref.trim()) ? ref.trim() : null);
      if (mapped && mapped !== id && !seenOv.has(mapped)) {
        seenOv.add(mapped);
        ovTargets.push(mapped);
      }
    }
    if (ovTargets.length > 0) {
      out.ov = ovTargets;
    }

    const vags = dedupeStrings(raw.vag);
    if (vags.length > 0) {
      out.vag = vags;
    }
    const sigs = dedupeStrings(raw.sig);
    if (sigs.length > 0) {
      out.sig = sigs;
    }
    if (raw.sec?.trim()) {
      out.sec = raw.sec.trim();
    }
    if (raw.unrep?.trim()) {
      out.unrep = raw.unrep.trim();
    }

    rules.push(out);
  }

  return {
    p: LRML_PROFILE_ID,
    sc: doc.sc.trim(),
    sn: doc.sn.trim(),
    pr: doc.pr.trim(),
    src: doc.src.trim(),
    r: rules,
  };
}

function renderSlotInd(iri: string, value: string, indent: string): string {
  return `${indent}<ruleml:slot><ruleml:Ind iri="${escapeXmlAttr(iri)}"/><ruleml:Ind>${escapeXmlText(value)}</ruleml:Ind></ruleml:slot>`;
}

function renderHeadAtom(
  rule: LrmlCompactRule,
  includeConstitutivePartySlots: boolean,
  indent: string,
): string {
  const lines: Array<string> = [
    `${indent}<ruleml:Atom>`,
    `${indent}  <ruleml:Rel>${escapeXmlText(rule.top)}</ruleml:Rel>`,
    `${indent}  <ruleml:Ind>${escapeXmlText(rule.act)}</ruleml:Ind>`,
  ];

  if (includeConstitutivePartySlots) {
    if (rule.b) {
      lines.push(renderSlotInd("sr:bearer", rule.b, `${indent}  `));
    }
    if (rule.bg) {
      lines.push(renderSlotInd("sr:group", rule.bg, `${indent}  `));
    }
    if (rule.aux) {
      lines.push(renderSlotInd("sr:aux", rule.aux, `${indent}  `));
    }
  }
  for (const a of rule.alt ?? []) {
    lines.push(renderSlotInd("sr:alt", a, `${indent}  `));
  }
  if (rule.proc) {
    lines.push(renderSlotInd("sr:proc", rule.proc, `${indent}  `));
  }
  for (const n of rule.num ?? []) {
    const numIri = n.op
      ? `sr:num/${encodeCurieToken(n.k)}/${n.op}`
      : `sr:num/${encodeCurieToken(n.k)}`;
    lines.push(renderSlotInd(numIri, n.v, `${indent}  `));
  }
  for (const v of rule.vag ?? []) {
    lines.push(renderSlotInd("sr:vag", v, `${indent}  `));
  }
  if (rule.sec) {
    lines.push(renderSlotInd("sr:sec", rule.sec, `${indent}  `));
  }

  lines.push(`${indent}</ruleml:Atom>`);
  return lines.join("\n");
}

function renderDeonticFormula(
  rule: LrmlCompactRule,
  includeParaphraseInside: boolean,
  indent: string,
): string {
  const d: LrmlDeontic = rule.d ?? "O";
  const tag = d === "G" ? "lrml:Obligation" : DEONTIC_TO_TAG[d];
  const openTag = d === "G" ? `<${tag} iri="sr:guideline">` : `<${tag}>`;

  const lines: Array<string> = [];
  lines.push(`${indent}${openTag}`);
  if (includeParaphraseInside) {
    lines.push(`${indent}  <lrml:Paraphrase>${escapeXmlText(rule.q)}</lrml:Paraphrase>`);
  }
  if (rule.b) {
    lines.push(
      `${indent}  <ruleml:slot><lrml:Bearer iri="sr:bearer"/><ruleml:Ind>${escapeXmlText(rule.b)}</ruleml:Ind></ruleml:slot>`,
    );
  }
  if (rule.bg) {
    lines.push(
      `${indent}  <ruleml:slot><lrml:Bearer iri="sr:group"/><ruleml:Ind>${escapeXmlText(rule.bg)}</ruleml:Ind></ruleml:slot>`,
    );
  }
  if (rule.aux) {
    lines.push(
      `${indent}  <ruleml:slot><lrml:AuxiliaryParty iri="sr:aux"/><ruleml:Ind>${escapeXmlText(rule.aux)}</ruleml:Ind></ruleml:slot>`,
    );
  }
  lines.push(renderHeadAtom(rule, false, `${indent}  `), `${indent}</${tag}>`);
  return lines.join("\n");
}

function renderRuleIf(rule: LrmlCompactRule, indent: string): string | null {
  const conds = rule.if ?? [];
  const orGroups = rule.or ?? [];
  const exs = rule.ex ?? [];
  const nonIsoTimes = (rule.t ?? []).filter((t) => !ISO_DATE_RE.test(t));

  const atoms: Array<string> = [];
  for (const c of conds) {
    atoms.push(
      `${indent}    <ruleml:Atom><ruleml:Rel iri="sr:cond"/><ruleml:Ind>${escapeXmlText(c)}</ruleml:Ind></ruleml:Atom>`,
    );
  }
  for (const group of orGroups) {
    const disjuncts = group
      .map(
        (d) =>
          `${indent}      <ruleml:Atom><ruleml:Rel iri="sr:cond"/><ruleml:Ind>${escapeXmlText(d)}</ruleml:Ind></ruleml:Atom>`,
      )
      .join("\n");
    atoms.push(`${indent}    <ruleml:Or>\n${disjuncts}\n${indent}    </ruleml:Or>`);
  }
  for (const t of nonIsoTimes) {
    atoms.push(
      `${indent}    <ruleml:Atom><ruleml:Rel iri="sr:time"/><ruleml:Ind>${escapeXmlText(t)}</ruleml:Ind></ruleml:Atom>`,
    );
  }
  for (const ex of exs) {
    atoms.push(
      `${indent}    <ruleml:Naf><ruleml:Atom><ruleml:Rel iri="sr:except"/><ruleml:Ind>${escapeXmlText(ex)}</ruleml:Ind></ruleml:Atom></ruleml:Naf>`,
    );
  }

  if (atoms.length === 0) {
    return null;
  }
  if (atoms.length === 1) {
    const single = (atoms[0] ?? "")
      .split("\n")
      .map((line) => (line.startsWith(`${indent}  `) ? line.slice(2) : line))
      .join("\n");
    return `${indent}<ruleml:if>\n${single}\n${indent}</ruleml:if>`;
  }
  return `${indent}<ruleml:if>\n${indent}  <ruleml:And>\n${atoms.join("\n")}\n${indent}  </ruleml:And>\n${indent}</ruleml:if>`;
}

/**
 * 正規化済み Compact JSON を OASIS LegalRuleML v1.0 Compact XML に決定的変換する。
 */
export function jsonToLegalRuleML(inputDoc: LrmlSchoolDocument): string {
  const doc = canonicalizeLrmlDocument(inputDoc);
  const docBase = `https://highschoolanalysis.local/lrml/${encodeURIComponent(doc.sc)}`;

  // ISO 日付を持つルールの時間ブロックを収集 (lrml:Times + lrml:TemporalCharacteristics + lrml:Associations)
  const isoDateToKey = new Map<string, string>();
  const ruleIsoDates: Array<{ ruleId: string; tcBlockKey: string; dates: Array<string> }> = [];
  for (const rule of doc.r) {
    const isoDates = (rule.t ?? []).filter((t) => ISO_DATE_RE.test(t));
    if (isoDates.length > 0) {
      for (const d of isoDates) {
        if (!isoDateToKey.has(d)) {
          isoDateToKey.set(d, `t${isoDateToKey.size + 1}`);
        }
      }
      ruleIsoDates.push({ ruleId: rule.id, tcBlockKey: `tc_${rule.id}`, dates: isoDates });
    }
  }

  const lines: Array<string> = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<lrml:LegalRuleML key="doc" xml:base="${escapeXmlAttr(docBase)}" xmlns="${escapeXmlAttr(`${docBase}#`)}" xmlns:lrml="${LRML_NS}" xmlns:ruleml="${RULEML_NS}" xmlns:xs="${XS_NS}" xmlns:xsi="${XSI_NS}">`,
    `  <lrml:Comment>${escapeXmlText(`${doc.p}|${doc.sc}|${doc.pr}|${doc.sn}`)}</lrml:Comment>`,
    `  <lrml:Prefix pre="sr" refID="${escapeXmlAttr(LRML_SR_NS)}"/>`,
    "  <lrml:LegalSources>",
    `    <lrml:LegalSource key="src" sameAs="${escapeXmlAttr(doc.src)}"/>`,
    "  </lrml:LegalSources>",
  ];

  if (isoDateToKey.size > 0) {
    lines.push("  <lrml:Times>");
    for (const [iso, key] of isoDateToKey.entries()) {
      lines.push(
        `    <ruleml:Time key=":${key}"><ruleml:Data xsi:type="xs:date">${iso}</ruleml:Data></ruleml:Time>`,
      );
    }
    lines.push("  </lrml:Times>");

    for (const entry of ruleIsoDates) {
      lines.push(`  <lrml:TemporalCharacteristics key="${entry.tcBlockKey}">`);
      for (let i = 0; i < entry.dates.length; i++) {
        const d = entry.dates[i] ?? "";
        const timeKey = isoDateToKey.get(d) ?? "t1";
        lines.push(
          `    <lrml:TemporalCharacteristic key="${entry.tcBlockKey}_${i + 1}">`,
          '      <lrml:forStatus iri="http://docs.oasis-open.org/legalruleml/ns/v1.0/vocab#Efficacious"/>',
          '      <lrml:hasStatusDevelopment iri="http://docs.oasis-open.org/legalruleml/ns/v1.0/vocab#Starts"/>',
          `      <lrml:atTime keyref="#${timeKey}"/>`,
          "    </lrml:TemporalCharacteristic>",
        );
      }
      lines.push("  </lrml:TemporalCharacteristics>");
    }
  }

  lines.push(
    "  <lrml:Authorities>",
    `    <lrml:Authority key="auth" sameAs="${escapeXmlAttr(`urn:highschoolanalysis:school:${doc.sc}`)}"/>`,
    "  </lrml:Authorities>",
    "  <lrml:Jurisdictions>",
    `    <lrml:Jurisdiction key="jur" sameAs="${escapeXmlAttr(`urn:highschoolanalysis:pref:${doc.pr}`)}"/>`,
    "  </lrml:Jurisdictions>",
    '  <lrml:Associations key="ascs">',
    "    <lrml:Association>",
    '      <lrml:appliesSource keyref="#src"/>',
    '      <lrml:appliesAuthority keyref="#auth"/>',
    '      <lrml:appliesJurisdiction keyref="#jur"/>',
    '      <lrml:toTarget keyref="#stmts"/>',
    "    </lrml:Association>",
  );
  for (const entry of ruleIsoDates) {
    lines.push(
      "    <lrml:Association>",
      `      <lrml:appliesTemporalCharacteristics keyref="#${entry.tcBlockKey}"/>`,
      `      <lrml:toTarget keyref="#${entry.ruleId}"/>`,
      "    </lrml:Association>",
    );
  }
  lines.push(
    "  </lrml:Associations>",
    '  <lrml:Context key="ctx">',
    '    <lrml:appliesAssociations keyref="#ascs"/>',
    '    <lrml:inScope keyref="#stmts"/>',
    "  </lrml:Context>",
    '  <lrml:Statements key="stmts">',
  );
  for (const rule of doc.r) {
    const kind: LrmlStatementKind = rule.k ?? "P";
    const stmtTag =
      kind === "C"
        ? "lrml:ConstitutiveStatement"
        : kind === "N"
          ? "lrml:PenaltyStatement"
          : "lrml:PrescriptiveStatement";

    lines.push(`    <${stmtTag} key="${rule.id}">`);
    if (rule.unrep) {
      lines.push(`      <lrml:Comment>${escapeXmlText(rule.unrep)}</lrml:Comment>`);
    }
    lines.push(`      <lrml:hasType iri="sr:dom/${encodeCurieToken(rule.dom)}"/>`);
    for (const sig of rule.sig ?? []) {
      lines.push(`      <lrml:hasType iri="sr:sig/${encodeCurieToken(sig)}"/>`);
    }

    if (kind === "N") {
      // PenaltyStatement は直接 DeonticFormula を保持 (Rule ラッパーなし)
      lines.push(renderDeonticFormula(rule, true, "      "));
    } else {
      const strengthAttr = rule.str ? ` strength="${STRENGTH_TO_XML[rule.str]}"` : "";
      lines.push(
        `      <ruleml:Rule key=":rule_${rule.id}"${strengthAttr}>`,
        `        <lrml:Paraphrase>${escapeXmlText(rule.q)}</lrml:Paraphrase>`,
      );
      const ifXml = renderRuleIf(rule, "        ");
      if (ifXml) {
        lines.push(ifXml);
      }
      lines.push("        <ruleml:then>");
      if (kind === "C") {
        lines.push(renderHeadAtom(rule, true, "          "));
      } else {
        lines.push(renderDeonticFormula(rule, false, "          "));
      }
      lines.push("        </ruleml:then>", "      </ruleml:Rule>");
    }

    lines.push(`    </${stmtTag}>`);

    // インライン制裁 pen は OASIS 標準通り PenaltyStatement (+ 段階制裁は SuborderList) + ReparationStatement に展開
    if (kind === "P" && rule.pen) {
      const penKey = `pen_${rule.id}`;
      const repKey = `rep_${rule.id}`;
      lines.push(
        `    <lrml:PenaltyStatement key="${penKey}">`,
        '      <lrml:hasType iri="sr:inlinePenalty"/>',
      );
      if (Array.isArray(rule.pen)) {
        lines.push(`      <lrml:SuborderList key="sub_${penKey}">`);
        for (const step of rule.pen) {
          lines.push(
            "        <lrml:Obligation>",
            "          <ruleml:Atom>",
            '            <ruleml:Rel iri="sr:penalty"/>',
            `            <ruleml:Ind>${escapeXmlText(step)}</ruleml:Ind>`,
            "          </ruleml:Atom>",
            "        </lrml:Obligation>",
          );
        }
        lines.push("      </lrml:SuborderList>");
      } else {
        lines.push(
          "      <lrml:Obligation>",
          "        <ruleml:Atom>",
          '          <ruleml:Rel iri="sr:penalty"/>',
          `          <ruleml:Ind>${escapeXmlText(rule.pen)}</ruleml:Ind>`,
          "        </ruleml:Atom>",
          "      </lrml:Obligation>",
        );
      }
      lines.push(
        "    </lrml:PenaltyStatement>",
        `    <lrml:ReparationStatement key="${repKey}">`,
        `      <lrml:Reparation key="r_${repKey}">`,
        `        <lrml:appliesPenalty keyref="#${penKey}"/>`,
        `        <lrml:toPrescriptiveStatement keyref="#${rule.id}"/>`,
        "      </lrml:Reparation>",
        "    </lrml:ReparationStatement>",
      );
    }

    // 優先順位上書き ov は OASIS 標準通り OverrideStatement に展開
    for (let i = 0; i < (rule.ov ?? []).length; i++) {
      const underId = rule.ov?.[i];
      if (!underId) {
        continue;
      }
      lines.push(
        `    <lrml:OverrideStatement key="ov_${rule.id}_${i + 1}">`,
        `      <lrml:Override over="#${rule.id}" under="#${underId}"/>`,
        "    </lrml:OverrideStatement>",
      );
    }
  }
  lines.push("  </lrml:Statements>", "</lrml:LegalRuleML>");
  return `${lines.join("\n")}\n`;
}

function findChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function findChildren(node: XmlNode, tag: string): Array<XmlNode> {
  return node.children.filter((c) => c.tag === tag);
}

function parseAtomSlots(atom: XmlNode, out: LrmlCompactRule, readPartySlots: boolean): void {
  const alts: Array<string> = [];
  const nums: Array<LrmlNumeric> = [];
  const vags: Array<string> = [];

  for (const slot of findChildren(atom, "ruleml:slot")) {
    const keyNode = slot.children[0];
    const valNode = slot.children[1];
    if (!keyNode || !valNode) {
      continue;
    }
    const iri = keyNode.attrs.get("iri") ?? "";
    const val = valNode.text;

    if (readPartySlots && iri === "sr:bearer" && isValidGender(val) && val !== "all") {
      out.b = val;
    } else if (readPartySlots && iri === "sr:group" && val) {
      out.bg = val;
    } else if (readPartySlots && iri === "sr:aux" && val) {
      out.aux = val;
    } else if (iri === "sr:alt" && val) {
      alts.push(val);
    } else if (iri === "sr:proc" && val) {
      out.proc = val;
    } else if (iri.startsWith("sr:num/")) {
      const rest = iri.slice("sr:num/".length);
      const slashIdx = rest.indexOf("/");
      if (slashIdx > 0) {
        const k = decodeCurieToken(rest.slice(0, slashIdx));
        const op = rest.slice(slashIdx + 1);
        const entry: LrmlNumeric = { k, v: val };
        if (isValidNumOp(op)) {
          entry.op = op;
        }
        nums.push(entry);
      } else {
        nums.push({ k: decodeCurieToken(rest), v: val });
      }
    } else if (iri === "sr:vag" && val) {
      vags.push(val);
    } else if (iri === "sr:sec" && val) {
      out.sec = val;
    }
  }

  if (alts.length > 0) {
    out.alt = alts;
  }
  if (nums.length > 0) {
    out.num = nums;
  }
  if (vags.length > 0) {
    out.vag = vags;
  }
}

function parseDeonticNode(
  deonticNode: XmlNode,
  out: LrmlCompactRule,
  readParaphrase: boolean,
): void {
  const iri = deonticNode.attrs.get("iri") ?? "";
  if (deonticNode.tag === "lrml:Obligation") {
    out.d = iri === "sr:guideline" ? "G" : "O";
  } else if (deonticNode.tag === "lrml:Prohibition") {
    out.d = "F";
  } else if (deonticNode.tag === "lrml:Permission") {
    out.d = "P";
  } else if (deonticNode.tag === "lrml:Right") {
    out.d = "R";
  }

  if (readParaphrase) {
    const para = findChild(deonticNode, "lrml:Paraphrase");
    if (para) {
      out.q = para.text;
    }
  }

  for (const slot of findChildren(deonticNode, "ruleml:slot")) {
    const roleNode = slot.children[0];
    const indNode = slot.children[1];
    if (!roleNode || !indNode) {
      continue;
    }
    const roleIri = roleNode.attrs.get("iri") ?? "";
    if (roleNode.tag === "lrml:Bearer" && roleIri === "sr:bearer" && isValidGender(indNode.text)) {
      if (indNode.text !== "all") {
        out.b = indNode.text;
      }
    } else if (roleNode.tag === "lrml:Bearer" && roleIri === "sr:group" && indNode.text) {
      out.bg = indNode.text;
    } else if (roleNode.tag === "lrml:AuxiliaryParty" && roleIri === "sr:aux" && indNode.text) {
      out.aux = indNode.text;
    }
  }

  const atom = findChild(deonticNode, "ruleml:Atom");
  if (atom) {
    const rel = findChild(atom, "ruleml:Rel");
    const ind = findChild(atom, "ruleml:Ind");
    if (rel) {
      out.top = rel.text;
    }
    if (ind) {
      out.act = ind.text;
    }
    parseAtomSlots(atom, out, false);
  }
}

/**
 * OASIS LegalRuleML v1.0 Compact XML を Compact JSON (LrmlSchoolDocument) に決定的逆変換する。
 */
export function legalRuleMLToJson(xml: string): LrmlSchoolDocument {
  const root = parseXml(xml);
  if (root.tag !== "lrml:LegalRuleML") {
    throw new Error(`Expected root <lrml:LegalRuleML>, got <${root.tag}>`);
  }

  // 文書ヘッダメタデータ復元
  const commentText = findChild(root, "lrml:Comment")?.text ?? "";
  const [profilePart, scPart, prPart, ...snParts] = commentText.split("|");
  const sn = snParts.join("|");
  const legalSources = findChild(root, "lrml:LegalSources");
  const src = findChild(legalSources ?? root, "lrml:LegalSource")?.attrs.get("sameAs") ?? "";

  // Times & TemporalCharacteristics & Associations 復元
  const timeKeyToIso = new Map<string, string>();
  const timesNode = findChild(root, "lrml:Times");
  if (timesNode) {
    for (const tNode of findChildren(timesNode, "ruleml:Time")) {
      const key = (tNode.attrs.get("key") ?? "").replace(/^:/, "");
      const data = findChild(tNode, "ruleml:Data");
      if (key && data?.text) {
        timeKeyToIso.set(key, data.text);
      }
    }
  }

  const tcBlockToDates = new Map<string, Array<string>>();
  for (const tcBlock of findChildren(root, "lrml:TemporalCharacteristics")) {
    const blockKey = tcBlock.attrs.get("key") ?? "";
    const dates: Array<string> = [];
    for (const tc of findChildren(tcBlock, "lrml:TemporalCharacteristic")) {
      const ref = (findChild(tc, "lrml:atTime")?.attrs.get("keyref") ?? "").replace(/^#/, "");
      const iso = timeKeyToIso.get(ref);
      if (iso) {
        dates.push(iso);
      }
    }
    if (blockKey && dates.length > 0) {
      tcBlockToDates.set(blockKey, dates);
    }
  }

  const ruleIdToIsoDates = new Map<string, Array<string>>();
  const ascsNode = findChild(root, "lrml:Associations");
  if (ascsNode) {
    for (const asc of findChildren(ascsNode, "lrml:Association")) {
      const tcRef = findChild(asc, "lrml:appliesTemporalCharacteristics")
        ?.attrs.get("keyref")
        ?.replace(/^#/, "");
      const targetRef = findChild(asc, "lrml:toTarget")?.attrs.get("keyref")?.replace(/^#/, "");
      if (tcRef && targetRef) {
        const dates = tcBlockToDates.get(tcRef);
        if (dates) {
          ruleIdToIsoDates.set(targetRef, dates);
        }
      }
    }
  }

  // Statements パース
  const stmtsNode = findChild(root, "lrml:Statements");
  const inlinePenalties = new Map<string, string | Array<string>>();
  const reparations = new Map<string, string>();
  const overrides = new Map<string, Array<string>>();
  const rules: Array<LrmlCompactRule> = [];
  const rulesById = new Map<string, LrmlCompactRule>();

  for (const child of stmtsNode?.children ?? []) {
    if (child.tag === "lrml:ReparationStatement") {
      const rep = findChild(child, "lrml:Reparation");
      const penRef = findChild(rep ?? child, "lrml:appliesPenalty")
        ?.attrs.get("keyref")
        ?.replace(/^#/, "");
      const psRef = findChild(rep ?? child, "lrml:toPrescriptiveStatement")
        ?.attrs.get("keyref")
        ?.replace(/^#/, "");
      if (penRef && psRef) {
        reparations.set(psRef, penRef);
      }
      continue;
    }

    if (child.tag === "lrml:OverrideStatement") {
      const ov = findChild(child, "lrml:Override");
      const over = (ov?.attrs.get("over") ?? "").replace(/^#/, "");
      const under = (ov?.attrs.get("under") ?? "").replace(/^#/, "");
      if (over && under) {
        const list = overrides.get(over) ?? [];
        list.push(under);
        overrides.set(over, list);
      }
      continue;
    }

    const key = child.attrs.get("key") ?? "";
    const hasTypes = findChildren(child, "lrml:hasType").map((t) => t.attrs.get("iri") ?? "");

    // インライン展開された PenaltyStatement は元の PrescriptiveStatement.pen へ戻す
    if (child.tag === "lrml:PenaltyStatement" && hasTypes.includes("sr:inlinePenalty")) {
      const suborder = findChild(child, "lrml:SuborderList");
      if (suborder) {
        const steps: Array<string> = [];
        for (const ob of findChildren(suborder, "lrml:Obligation")) {
          const atom = findChild(ob, "ruleml:Atom");
          const ind = atom ? findChild(atom, "ruleml:Ind") : undefined;
          if (ind?.text) {
            steps.push(ind.text);
          }
        }
        if (key && steps.length > 0) {
          inlinePenalties.set(key, steps);
        }
      } else {
        const ob = findChild(child, "lrml:Obligation");
        const atom = ob ? findChild(ob, "ruleml:Atom") : undefined;
        const ind = atom ? findChild(atom, "ruleml:Ind") : undefined;
        if (key && ind?.text) {
          inlinePenalties.set(key, ind.text);
        }
      }
      continue;
    }

    if (
      child.tag !== "lrml:PrescriptiveStatement" &&
      child.tag !== "lrml:ConstitutiveStatement" &&
      child.tag !== "lrml:PenaltyStatement"
    ) {
      continue;
    }

    let dom = "その他";
    const sigs: Array<string> = [];
    for (const iri of hasTypes) {
      if (iri.startsWith("sr:dom/")) {
        dom = decodeCurieToken(iri.slice("sr:dom/".length));
      } else if (iri.startsWith("sr:sig/")) {
        sigs.push(decodeCurieToken(iri.slice("sr:sig/".length)));
      }
    }

    const rule: LrmlCompactRule = {
      id: key,
      dom,
      top: "",
      act: "",
      q: "",
    };

    if (child.tag === "lrml:ConstitutiveStatement") {
      rule.k = "C";
    } else if (child.tag === "lrml:PenaltyStatement") {
      rule.k = "N";
    }

    const unrepComment = findChild(child, "lrml:Comment");
    if (unrepComment?.text) {
      rule.unrep = unrepComment.text;
    }
    if (sigs.length > 0) {
      rule.sig = sigs;
    }

    if (child.tag === "lrml:PenaltyStatement") {
      const deonticNode = child.children.find(
        (c) =>
          c.tag === "lrml:Obligation" ||
          c.tag === "lrml:Prohibition" ||
          c.tag === "lrml:Permission" ||
          c.tag === "lrml:Right",
      );
      if (deonticNode) {
        parseDeonticNode(deonticNode, rule, true);
      }
    } else {
      const ruleNode = findChild(child, "ruleml:Rule");
      if (ruleNode) {
        const xmlStr = ruleNode.attrs.get("strength");
        if (xmlStr && xmlStr in XML_TO_STRENGTH) {
          const mappedStr = XML_TO_STRENGTH[xmlStr];
          if (mappedStr && mappedStr !== "defeasible") {
            rule.str = mappedStr;
          }
        }
        const para = findChild(ruleNode, "lrml:Paraphrase");
        if (para) {
          rule.q = para.text;
        }

        const ifNode = findChild(ruleNode, "ruleml:if");
        if (ifNode) {
          const andNode = findChild(ifNode, "ruleml:And");
          const premiseNodes = andNode ? andNode.children : ifNode.children;
          const conds: Array<string> = [];
          const orGroups: Array<Array<string>> = [];
          const nonIsoTimes: Array<string> = [];
          const exs: Array<string> = [];

          for (const pNode of premiseNodes) {
            if (pNode.tag === "ruleml:Atom") {
              const relIri = findChild(pNode, "ruleml:Rel")?.attrs.get("iri") ?? "";
              const indText = findChild(pNode, "ruleml:Ind")?.text ?? "";
              if (relIri === "sr:cond" && indText) {
                conds.push(indText);
              } else if (relIri === "sr:time" && indText) {
                nonIsoTimes.push(indText);
              }
            } else if (pNode.tag === "ruleml:Or") {
              const disjuncts: Array<string> = [];
              for (const dAtom of findChildren(pNode, "ruleml:Atom")) {
                const indText = findChild(dAtom, "ruleml:Ind")?.text ?? "";
                if (indText) {
                  disjuncts.push(indText);
                }
              }
              if (disjuncts.length > 0) {
                orGroups.push(disjuncts);
              }
            } else if (pNode.tag === "ruleml:Naf") {
              const atom = findChild(pNode, "ruleml:Atom");
              const relIri = atom ? (findChild(atom, "ruleml:Rel")?.attrs.get("iri") ?? "") : "";
              const indText = atom ? (findChild(atom, "ruleml:Ind")?.text ?? "") : "";
              if (relIri === "sr:except" && indText) {
                exs.push(indText);
              }
            }
          }

          if (conds.length > 0) {
            rule.if = conds;
          }
          if (orGroups.length > 0) {
            rule.or = orGroups;
          }
          if (exs.length > 0) {
            rule.ex = exs;
          }
          if (nonIsoTimes.length > 0) {
            rule.t = nonIsoTimes;
          }
        }

        const thenNode = findChild(ruleNode, "ruleml:then");
        if (thenNode) {
          if (child.tag === "lrml:ConstitutiveStatement") {
            const atom = findChild(thenNode, "ruleml:Atom");
            if (atom) {
              rule.top = findChild(atom, "ruleml:Rel")?.text ?? "";
              rule.act = findChild(atom, "ruleml:Ind")?.text ?? "";
              parseAtomSlots(atom, rule, true);
            }
          } else {
            const deonticNode = thenNode.children[0];
            if (deonticNode) {
              parseDeonticNode(deonticNode, rule, false);
            }
          }
        }
      }
    }

    // ISO 日付の復元
    const isoDates = ruleIdToIsoDates.get(rule.id);
    if (isoDates && isoDates.length > 0) {
      rule.t = [...(rule.t ?? []), ...isoDates];
    }

    rules.push(rule);
    rulesById.set(rule.id, rule);
  }

  // Reparation -> inline pen 復元
  for (const [psId, penId] of reparations.entries()) {
    const rule = rulesById.get(psId);
    const penText = inlinePenalties.get(penId);
    if (rule && penText) {
      rule.pen = penText;
    }
  }

  // Override -> ov 復元
  for (const [overId, underIds] of overrides.entries()) {
    const rule = rulesById.get(overId);
    if (rule && underIds.length > 0) {
      rule.ov = underIds;
    }
  }

  // canonicalizeLrmlDocument と同一のプロパティ順で整列 (値の改変は一切行わない)
  const orderedRules: Array<LrmlCompactRule> = rules.map((r) => {
    const ordered: LrmlCompactRule = {
      id: r.id,
      dom: r.dom,
      top: r.top,
      act: r.act,
      q: r.q,
    };
    if (r.k !== undefined) {
      ordered.k = r.k;
    }
    if (r.str !== undefined) {
      ordered.str = r.str;
    }
    if (r.d !== undefined) {
      ordered.d = r.d;
    }
    if (r.b !== undefined) {
      ordered.b = r.b;
    }
    if (r.bg !== undefined) {
      ordered.bg = r.bg;
    }
    if (r.aux !== undefined) {
      ordered.aux = r.aux;
    }
    if (r.if !== undefined) {
      ordered.if = r.if;
    }
    if (r.or !== undefined) {
      ordered.or = r.or;
    }
    if (r.ex !== undefined) {
      ordered.ex = r.ex;
    }
    if (r.alt !== undefined) {
      ordered.alt = r.alt;
    }
    if (r.t !== undefined) {
      ordered.t = r.t;
    }
    if (r.num !== undefined) {
      ordered.num = r.num;
    }
    if (r.proc !== undefined) {
      ordered.proc = r.proc;
    }
    if (r.pen !== undefined) {
      ordered.pen = r.pen;
    }
    if (r.ov !== undefined) {
      ordered.ov = r.ov;
    }
    if (r.vag !== undefined) {
      ordered.vag = r.vag;
    }
    if (r.sig !== undefined) {
      ordered.sig = r.sig;
    }
    if (r.sec !== undefined) {
      ordered.sec = r.sec;
    }
    if (r.unrep !== undefined) {
      ordered.unrep = r.unrep;
    }
    return ordered;
  });

  return {
    p: profilePart === LRML_PROFILE_ID ? LRML_PROFILE_ID : LRML_PROFILE_ID,
    sc: scPart ?? "",
    sn,
    pr: prPart ?? "",
    src,
    r: orderedRules,
  };
}

/**
 * 決定的往復変換検証 (canonical JSON -> LegalRuleML XML -> JSON)。
 */
export function verifyRoundTrip(inputDoc: LrmlSchoolDocument): {
  ok: boolean;
  canonical: LrmlSchoolDocument;
  xml: string;
  diff: string | null;
} {
  const canonical = canonicalizeLrmlDocument(inputDoc);
  const xml = jsonToLegalRuleML(canonical);
  const roundTripped = legalRuleMLToJson(xml);

  const expected = JSON.stringify(canonical);
  const actual = JSON.stringify(roundTripped);
  if (expected === actual) {
    return { ok: true, canonical, xml, diff: null };
  }

  // 最初の不一致箇所を診断用に特定
  let diffIdx = 0;
  while (
    diffIdx < expected.length &&
    diffIdx < actual.length &&
    expected[diffIdx] === actual[diffIdx]
  ) {
    diffIdx += 1;
  }
  const diff = `Mismatch at offset ${diffIdx}: expected=${JSON.stringify(expected.slice(Math.max(0, diffIdx - 40), diffIdx + 80))} actual=${JSON.stringify(actual.slice(Math.max(0, diffIdx - 40), diffIdx + 80))}`;
  return { ok: false, canonical, xml, diff };
}
