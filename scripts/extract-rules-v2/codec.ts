/**
 * First-Order Defeasible LegalRuleML (lrml-sr/2.0) <-> OASIS LegalRuleML v1.0 Compact XML
 * 1:1 決定的双方向変換器。
 *
 * - 全 Rule に closure="universal" を付与し、"?x" を <ruleml:Var>x</ruleml:Var> へ変換
 * - 述語は正規化 IRI (sr:<rel>) の <ruleml:Rel iri="sr:..."/> として表現
 * - 強否定 "!rel" は <ruleml:Neg><ruleml:Atom>...</ruleml:Atom></ruleml:Neg>
 * - 例外 ex は <ruleml:Naf><ruleml:Atom>...</ruleml:Atom></ruleml:Naf>
 * - 違反前提 viol は <lrml:Violation keyref="#..."/>
 * - 段階制裁 pen 配列は <lrml:SuborderList> + <lrml:ReparationStatement>
 */
import { escapeXmlAttr, escapeXmlText, parseXml } from "../extract-rules/xml-parser";
import type { XmlNode } from "../extract-rules/xml-parser";
import { LRML_NS, LRML_V2_PROFILE_ID, LRML_V2_SR_NS, RULEML_NS, XS_NS, XSI_NS } from "./types";
import type {
  LrmlAtomTuple,
  LrmlV2Deontic,
  LrmlV2Document,
  LrmlV2Kind,
  LrmlV2Rule,
  LrmlV2Strength,
} from "./types";

const NCNAME_RE = /^[A-Za-z_][A-Za-z0-9._-]*$/;

const DEONTIC_TO_TAG: Record<Exclude<LrmlV2Deontic, "G">, string> = {
  O: "lrml:Obligation",
  F: "lrml:Prohibition",
  P: "lrml:Permission",
  R: "lrml:Right",
};

const STRENGTH_TO_XML: Record<LrmlV2Strength, string> = {
  strict: "StrictStrength",
  defeasible: "defeasible",
  defeater: "defeater",
};

const XML_TO_STRENGTH: Record<string, LrmlV2Strength> = {
  StrictStrength: "strict",
  defeasible: "defeasible",
  defeater: "defeater",
};

function sanitizeNcName(raw: string, fallback: string): string {
  const cleaned = raw.trim().replaceAll(/[^A-Za-z0-9._-]/g, "_");
  return cleaned && NCNAME_RE.test(cleaned) ? cleaned : fallback;
}

function encodeCurieToken(value: string): string {
  return encodeURIComponent(value);
}

function decodeCurieToken(encoded: string): string {
  return decodeURIComponent(encoded);
}

function normalizeTuple(raw: LrmlAtomTuple | undefined): LrmlAtomTuple | null {
  if (!raw || !Array.isArray(raw) || raw.length === 0) {
    return null;
  }
  const rel = (raw[0] ?? "").trim();
  if (!rel) {
    return null;
  }
  const args = raw
    .slice(1)
    .map((a) => String(a).trim())
    .filter(Boolean);
  return [rel, ...args];
}

function dedupeStrings(arr: Array<string> | undefined): Array<string> {
  if (!arr) {
    return [];
  }
  const seen = new Set<string>();
  const out: Array<string> = [];
  for (const s of arr) {
    const t = s.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function isTupleArray(pen: LrmlAtomTuple | Array<LrmlAtomTuple>): pen is Array<LrmlAtomTuple> {
  return Array.isArray(pen[0]);
}

export function canonicalizeV2Document(doc: LrmlV2Document): LrmlV2Document {
  const usedIds = new Set<string>();
  const idMap = new Map<string, string>();
  const normalizedIds: Array<string> = [];

  for (let i = 0; i < doc.r.length; i++) {
    const rule = doc.r[i];
    if (!rule) {
      continue;
    }
    const base = sanitizeNcName(rule.id, `r${i + 1}`);
    let cand = base;
    let suffix = 2;
    while (usedIds.has(cand)) {
      cand = `${base}_${suffix}`;
      suffix += 1;
    }
    usedIds.add(cand);
    idMap.set(rule.id, cand);
    normalizedIds.push(cand);
  }

  const rules: Array<LrmlV2Rule> = [];
  for (let i = 0; i < doc.r.length; i++) {
    const raw = doc.r[i];
    const id = normalizedIds[i];
    if (!raw || !id) {
      continue;
    }
    const thenTuple = normalizeTuple(raw.then);
    if (!thenTuple) {
      continue;
    }

    const kind: LrmlV2Kind = raw.k === "C" || raw.k === "N" ? raw.k : "P";
    const strength: LrmlV2Strength =
      raw.str === "strict" || raw.str === "defeater" ? raw.str : "defeasible";

    const out: LrmlV2Rule = {
      id,
      dom: raw.dom.trim() || "その他",
      then: thenTuple,
      q: raw.q.trim(),
    };

    if (kind !== "P") {
      out.k = kind;
    }
    if (kind !== "N" && strength !== "defeasible") {
      out.str = strength;
    }
    if (kind === "P" || kind === "N") {
      out.d =
        raw.d === "O" || raw.d === "F" || raw.d === "P" || raw.d === "R" || raw.d === "G"
          ? raw.d
          : "O";
    }
    const bearer = raw.b?.trim();
    if (bearer && bearer !== "?s") {
      out.b = bearer;
    }
    if (raw.aux?.trim()) {
      out.aux = raw.aux.trim();
    }

    if (kind !== "N") {
      const ifAtoms = (raw.if ?? [])
        .map(normalizeTuple)
        .filter((t): t is LrmlAtomTuple => t !== null);
      const orGroups: Array<Array<LrmlAtomTuple>> = [];
      for (const g of raw.or ?? []) {
        const cleaned = g.map(normalizeTuple).filter((t): t is LrmlAtomTuple => t !== null);
        if (cleaned.length >= 2) {
          orGroups.push(cleaned);
        } else if (cleaned.length === 1 && cleaned[0]) {
          ifAtoms.push(cleaned[0]);
        }
      }
      const exAtoms = (raw.ex ?? [])
        .map(normalizeTuple)
        .filter((t): t is LrmlAtomTuple => t !== null);
      const violRefs: Array<string> = [];
      const seenViol = new Set<string>();
      for (const ref of raw.viol ?? []) {
        const mapped = idMap.get(ref.trim()) ?? (usedIds.has(ref.trim()) ? ref.trim() : null);
        if (mapped && mapped !== id && !seenViol.has(mapped)) {
          seenViol.add(mapped);
          violRefs.push(mapped);
        }
      }

      if (ifAtoms.length > 0) {
        out.if = ifAtoms;
      }
      if (orGroups.length > 0) {
        out.or = orGroups;
      }
      if (exAtoms.length > 0) {
        out.ex = exAtoms;
      }
      if (violRefs.length > 0) {
        out.viol = violRefs;
      }
    }

    if (kind === "P" && raw.pen) {
      if (isTupleArray(raw.pen)) {
        const steps = raw.pen.map(normalizeTuple).filter((t): t is LrmlAtomTuple => t !== null);
        if (steps.length >= 2) {
          out.pen = steps;
        } else if (steps.length === 1 && steps[0]) {
          out.pen = steps[0];
        }
      } else {
        const single = normalizeTuple(raw.pen);
        if (single) {
          out.pen = single;
        }
      }
    }

    const ovRefs: Array<string> = [];
    const seenOv = new Set<string>();
    for (const ref of raw.ov ?? []) {
      const mapped = idMap.get(ref.trim()) ?? (usedIds.has(ref.trim()) ? ref.trim() : null);
      if (mapped && mapped !== id && !seenOv.has(mapped)) {
        seenOv.add(mapped);
        ovRefs.push(mapped);
      }
    }
    if (ovRefs.length > 0) {
      out.ov = ovRefs;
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
    p: LRML_V2_PROFILE_ID,
    sc: doc.sc.trim(),
    sn: doc.sn.trim(),
    pr: doc.pr.trim(),
    src: doc.src.trim(),
    r: rules,
  };
}

function renderTerm(term: string): string {
  if (term.startsWith("?") && term.length > 1) {
    return `<ruleml:Var>${escapeXmlText(term.slice(1))}</ruleml:Var>`;
  }
  return `<ruleml:Ind>${escapeXmlText(term)}</ruleml:Ind>`;
}

function renderAtomTuple(
  tuple: LrmlAtomTuple,
  indent: string,
  extraSlots: Array<string> = [],
): string {
  const rawRel = tuple[0];
  const isNeg = rawRel.startsWith("!") && rawRel.length > 1;
  const rel = isNeg ? rawRel.slice(1) : rawRel;
  const args = tuple.slice(1);

  const innerIndent = isNeg ? `${indent}  ` : indent;
  const termXml = args.map((a) => renderTerm(a)).join("");
  const relXml = `<ruleml:Rel iri="sr:${encodeCurieToken(rel)}"/>`;

  let atomXml: string;
  if (extraSlots.length === 0) {
    atomXml = `${innerIndent}<ruleml:Atom>${relXml}${termXml}</ruleml:Atom>`;
  } else {
    atomXml = [
      `${innerIndent}<ruleml:Atom>`,
      `${innerIndent}  ${relXml}${termXml}`,
      ...extraSlots.map((s) => `${innerIndent}  ${s}`),
      `${innerIndent}</ruleml:Atom>`,
    ].join("\n");
  }

  if (isNeg) {
    return `${indent}<ruleml:Neg>\n${atomXml}\n${indent}</ruleml:Neg>`;
  }
  return atomXml;
}

function renderDeonticFormula(
  rule: LrmlV2Rule,
  includeParaphraseInside: boolean,
  indent: string,
): string {
  const d: LrmlV2Deontic = rule.d ?? "O";
  const tag = d === "G" ? "lrml:Obligation" : DEONTIC_TO_TAG[d];
  const openTag = d === "G" ? `<${tag} iri="sr:guideline">` : `<${tag}>`;

  const lines: Array<string> = [`${indent}${openTag}`];
  if (includeParaphraseInside) {
    lines.push(`${indent}  <lrml:Paraphrase>${escapeXmlText(rule.q)}</lrml:Paraphrase>`);
  }
  if (rule.b) {
    lines.push(
      `${indent}  <ruleml:slot><lrml:Bearer iri="sr:bearer"/>${renderTerm(rule.b)}</ruleml:slot>`,
    );
  }
  if (rule.aux) {
    lines.push(
      `${indent}  <ruleml:slot><lrml:AuxiliaryParty iri="sr:aux"/>${renderTerm(rule.aux)}</ruleml:slot>`,
    );
  }

  const headSlots: Array<string> = [];
  for (const v of rule.vag ?? []) {
    headSlots.push(
      `<ruleml:slot><ruleml:Ind iri="sr:vag"/><ruleml:Ind>${escapeXmlText(v)}</ruleml:Ind></ruleml:slot>`,
    );
  }
  if (rule.sec) {
    headSlots.push(
      `<ruleml:slot><ruleml:Ind iri="sr:sec"/><ruleml:Ind>${escapeXmlText(rule.sec)}</ruleml:Ind></ruleml:slot>`,
    );
  }

  lines.push(renderAtomTuple(rule.then, `${indent}  `, headSlots), `${indent}</${tag}>`);
  return lines.join("\n");
}

function renderRuleIf(rule: LrmlV2Rule, indent: string): string | null {
  const parts: Array<string> = [];
  for (const a of rule.if ?? []) {
    parts.push(renderAtomTuple(a, `${indent}    `));
  }
  for (const g of rule.or ?? []) {
    const disjuncts = g.map((a) => renderAtomTuple(a, `${indent}      `)).join("\n");
    parts.push(`${indent}    <ruleml:Or>\n${disjuncts}\n${indent}    </ruleml:Or>`);
  }
  for (const ex of rule.ex ?? []) {
    parts.push(
      `${indent}    <ruleml:Naf>\n${renderAtomTuple(ex, `${indent}      `)}\n${indent}    </ruleml:Naf>`,
    );
  }
  for (const vId of rule.viol ?? []) {
    parts.push(`${indent}    <lrml:Violation keyref="#${vId}"/>`);
  }

  if (parts.length === 0) {
    return null;
  }
  if (parts.length === 1) {
    const single = (parts[0] ?? "")
      .split("\n")
      .map((line) => (line.startsWith(`${indent}  `) ? line.slice(2) : line))
      .join("\n");
    return `${indent}<ruleml:if>\n${single}\n${indent}</ruleml:if>`;
  }
  return `${indent}<ruleml:if>\n${indent}  <ruleml:And>\n${parts.join("\n")}\n${indent}  </ruleml:And>\n${indent}</ruleml:if>`;
}

export function jsonToLegalRuleMLV2(inputDoc: LrmlV2Document): string {
  const doc = canonicalizeV2Document(inputDoc);
  const docBase = `https://highschoolanalysis.local/lrml-v2/${encodeURIComponent(doc.sc)}`;

  const lines: Array<string> = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<lrml:LegalRuleML key="doc" xml:base="${escapeXmlAttr(docBase)}" xmlns="${escapeXmlAttr(`${docBase}#`)}" xmlns:lrml="${LRML_NS}" xmlns:ruleml="${RULEML_NS}" xmlns:xs="${XS_NS}" xmlns:xsi="${XSI_NS}">`,
    `  <lrml:Comment>${escapeXmlText(`${doc.p}|${doc.sc}|${doc.pr}|${doc.sn}`)}</lrml:Comment>`,
    `  <lrml:Prefix pre="sr" refID="${escapeXmlAttr(LRML_V2_SR_NS)}"/>`,
    "  <lrml:LegalSources>",
    `    <lrml:LegalSource key="src" sameAs="${escapeXmlAttr(doc.src)}"/>`,
    "  </lrml:LegalSources>",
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
    "  </lrml:Associations>",
    '  <lrml:Context key="ctx">',
    '    <lrml:appliesAssociations keyref="#ascs"/>',
    '    <lrml:inScope keyref="#stmts"/>',
    "  </lrml:Context>",
    '  <lrml:Statements key="stmts">',
  ];

  for (const rule of doc.r) {
    const kind: LrmlV2Kind = rule.k ?? "P";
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
      lines.push(renderDeonticFormula(rule, true, "      "));
    } else {
      const strengthAttr = rule.str ? ` strength="${STRENGTH_TO_XML[rule.str]}"` : "";
      lines.push(
        `      <ruleml:Rule key=":rule_${rule.id}" closure="universal"${strengthAttr}>`,
        `        <lrml:Paraphrase>${escapeXmlText(rule.q)}</lrml:Paraphrase>`,
      );
      const ifXml = renderRuleIf(rule, "        ");
      if (ifXml) {
        lines.push(ifXml);
      }
      lines.push("        <ruleml:then>");
      if (kind === "C") {
        const cSlots: Array<string> = [];
        if (rule.b) {
          cSlots.push(
            `<ruleml:slot><ruleml:Ind iri="sr:bearer"/>${renderTerm(rule.b)}</ruleml:slot>`,
          );
        }
        if (rule.aux) {
          cSlots.push(
            `<ruleml:slot><ruleml:Ind iri="sr:aux"/>${renderTerm(rule.aux)}</ruleml:slot>`,
          );
        }
        for (const v of rule.vag ?? []) {
          cSlots.push(
            `<ruleml:slot><ruleml:Ind iri="sr:vag"/><ruleml:Ind>${escapeXmlText(v)}</ruleml:Ind></ruleml:slot>`,
          );
        }
        if (rule.sec) {
          cSlots.push(
            `<ruleml:slot><ruleml:Ind iri="sr:sec"/><ruleml:Ind>${escapeXmlText(rule.sec)}</ruleml:Ind></ruleml:slot>`,
          );
        }
        lines.push(renderAtomTuple(rule.then, "          ", cSlots));
      } else {
        lines.push(renderDeonticFormula(rule, false, "          "));
      }
      lines.push("        </ruleml:then>", "      </ruleml:Rule>");
    }

    lines.push(`    </${stmtTag}>`);

    if (kind === "P" && rule.pen) {
      const penKey = `pen_${rule.id}`;
      const repKey = `rep_${rule.id}`;
      lines.push(
        `    <lrml:PenaltyStatement key="${penKey}">`,
        '      <lrml:hasType iri="sr:inlinePenalty"/>',
      );
      if (isTupleArray(rule.pen)) {
        lines.push(`      <lrml:SuborderList key="sub_${penKey}">`);
        for (const step of rule.pen) {
          lines.push(
            "        <lrml:Obligation>",
            renderAtomTuple(step, "          "),
            "        </lrml:Obligation>",
          );
        }
        lines.push("      </lrml:SuborderList>");
      } else {
        lines.push(
          "      <lrml:Obligation>",
          renderAtomTuple(rule.pen, "        "),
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

function parseTermNode(node: XmlNode): string {
  if (node.tag === "ruleml:Var") {
    return `?${node.text}`;
  }
  return node.text;
}

function parseAtomNode(node: XmlNode, outRule?: LrmlV2Rule, readPartySlots = false): LrmlAtomTuple {
  let isNeg = false;
  let atom = node;
  if (node.tag === "ruleml:Neg") {
    isNeg = true;
    atom = findChild(node, "ruleml:Atom") ?? node;
  }

  const relNode = findChild(atom, "ruleml:Rel");
  const relIri = relNode?.attrs.get("iri") ?? "";
  const relName = relIri.startsWith("sr:")
    ? decodeCurieToken(relIri.slice("sr:".length))
    : (relNode?.text ?? "");

  const args: Array<string> = [];
  const vags: Array<string> = [];

  for (const child of atom.children) {
    if (child.tag === "ruleml:Var" || child.tag === "ruleml:Ind") {
      args.push(parseTermNode(child));
    } else if (child.tag === "ruleml:slot" && outRule) {
      const kNode = child.children[0];
      const vNode = child.children[1];
      if (!kNode || !vNode) {
        continue;
      }
      const iri = kNode.attrs.get("iri") ?? "";
      const val = parseTermNode(vNode);
      if (readPartySlots && iri === "sr:bearer" && val && val !== "?s") {
        outRule.b = val;
      } else if (readPartySlots && iri === "sr:aux" && val) {
        outRule.aux = val;
      } else if (iri === "sr:vag" && val) {
        vags.push(val);
      } else if (iri === "sr:sec" && val) {
        outRule.sec = val;
      }
    }
  }

  if (outRule && vags.length > 0) {
    outRule.vag = vags;
  }

  return [isNeg ? `!${relName}` : relName, ...args];
}

function parseDeonticNode(deonticNode: XmlNode, out: LrmlV2Rule, readParaphrase: boolean): void {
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
    const termNode = slot.children[1];
    if (!roleNode || !termNode) {
      continue;
    }
    const roleIri = roleNode.attrs.get("iri") ?? "";
    const val = parseTermNode(termNode);
    if (roleNode.tag === "lrml:Bearer" && roleIri === "sr:bearer" && val && val !== "?s") {
      out.b = val;
    } else if (roleNode.tag === "lrml:AuxiliaryParty" && roleIri === "sr:aux" && val) {
      out.aux = val;
    }
  }

  const formulaNode = deonticNode.children.find(
    (c) => c.tag === "ruleml:Atom" || c.tag === "ruleml:Neg",
  );
  if (formulaNode) {
    out.then = parseAtomNode(formulaNode, out, false);
  }
}

export function legalRuleMLV2ToJson(xml: string): LrmlV2Document {
  const root = parseXml(xml);
  if (root.tag !== "lrml:LegalRuleML") {
    throw new Error(`Expected <lrml:LegalRuleML>, got <${root.tag}>`);
  }

  const commentText = findChild(root, "lrml:Comment")?.text ?? "";
  const [, scPart, prPart, ...snParts] = commentText.split("|");
  const sn = snParts.join("|");
  const legalSources = findChild(root, "lrml:LegalSources");
  const src = findChild(legalSources ?? root, "lrml:LegalSource")?.attrs.get("sameAs") ?? "";

  const stmtsNode = findChild(root, "lrml:Statements");
  const inlinePenalties = new Map<string, LrmlAtomTuple | Array<LrmlAtomTuple>>();
  const reparations = new Map<string, string>();
  const overrides = new Map<string, Array<string>>();
  const rules: Array<LrmlV2Rule> = [];
  const rulesById = new Map<string, LrmlV2Rule>();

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

    if (child.tag === "lrml:PenaltyStatement" && hasTypes.includes("sr:inlinePenalty")) {
      const suborder = findChild(child, "lrml:SuborderList");
      if (suborder) {
        const steps: Array<LrmlAtomTuple> = [];
        for (const ob of findChildren(suborder, "lrml:Obligation")) {
          const fNode = ob.children.find((c) => c.tag === "ruleml:Atom" || c.tag === "ruleml:Neg");
          if (fNode) {
            steps.push(parseAtomNode(fNode));
          }
        }
        if (key && steps.length > 0) {
          inlinePenalties.set(key, steps);
        }
      } else {
        const ob = findChild(child, "lrml:Obligation");
        const fNode = ob?.children.find((c) => c.tag === "ruleml:Atom" || c.tag === "ruleml:Neg");
        if (key && fNode) {
          inlinePenalties.set(key, parseAtomNode(fNode));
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

    const rule: LrmlV2Rule = {
      id: key,
      dom,
      then: ["unknown"],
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
          const ifAtoms: Array<LrmlAtomTuple> = [];
          const orGroups: Array<Array<LrmlAtomTuple>> = [];
          const exAtoms: Array<LrmlAtomTuple> = [];
          const viols: Array<string> = [];

          for (const pNode of premiseNodes) {
            if (pNode.tag === "ruleml:Atom" || pNode.tag === "ruleml:Neg") {
              ifAtoms.push(parseAtomNode(pNode));
            } else if (pNode.tag === "ruleml:Or") {
              const g = pNode.children
                .filter((c) => c.tag === "ruleml:Atom" || c.tag === "ruleml:Neg")
                .map((c) => parseAtomNode(c));
              if (g.length > 0) {
                orGroups.push(g);
              }
            } else if (pNode.tag === "ruleml:Naf") {
              const inner = pNode.children.find(
                (c) => c.tag === "ruleml:Atom" || c.tag === "ruleml:Neg",
              );
              if (inner) {
                exAtoms.push(parseAtomNode(inner));
              }
            } else if (pNode.tag === "lrml:Violation") {
              const ref = (pNode.attrs.get("keyref") ?? "").replace(/^#/, "");
              if (ref) {
                viols.push(ref);
              }
            }
          }

          if (ifAtoms.length > 0) {
            rule.if = ifAtoms;
          }
          if (orGroups.length > 0) {
            rule.or = orGroups;
          }
          if (exAtoms.length > 0) {
            rule.ex = exAtoms;
          }
          if (viols.length > 0) {
            rule.viol = viols;
          }
        }

        const thenNode = findChild(ruleNode, "ruleml:then");
        if (thenNode) {
          if (child.tag === "lrml:ConstitutiveStatement") {
            const fNode = thenNode.children.find(
              (c) => c.tag === "ruleml:Atom" || c.tag === "ruleml:Neg",
            );
            if (fNode) {
              rule.then = parseAtomNode(fNode, rule, true);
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

    rules.push(rule);
    rulesById.set(rule.id, rule);
  }

  for (const [psId, penId] of reparations.entries()) {
    const rule = rulesById.get(psId);
    const penVal = inlinePenalties.get(penId);
    if (rule && penVal) {
      rule.pen = penVal;
    }
  }

  for (const [overId, underIds] of overrides.entries()) {
    const rule = rulesById.get(overId);
    if (rule && underIds.length > 0) {
      rule.ov = underIds;
    }
  }

  // canonicalizeV2Document と同一のキー順で整列
  const orderedRules: Array<LrmlV2Rule> = rules.map((r) => {
    const ordered: LrmlV2Rule = {
      id: r.id,
      dom: r.dom,
      then: r.then,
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
    if (r.viol !== undefined) {
      ordered.viol = r.viol;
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
    p: LRML_V2_PROFILE_ID,
    sc: scPart ?? "",
    sn,
    pr: prPart ?? "",
    src,
    r: orderedRules,
  };
}

export function verifyV2RoundTrip(inputDoc: LrmlV2Document): {
  ok: boolean;
  canonical: LrmlV2Document;
  xml: string;
  diff: string | null;
} {
  const canonical = canonicalizeV2Document(inputDoc);
  const xml = jsonToLegalRuleMLV2(canonical);
  const roundTripped = legalRuleMLV2ToJson(xml);

  const expected = JSON.stringify(canonical);
  const actual = JSON.stringify(roundTripped);
  if (expected === actual) {
    return { ok: true, canonical, xml, diff: null };
  }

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
