import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GitBranch,
  Grid2x2,
  Layers,
  ListTree,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ALL_CATEGORIES,
  atomToNaturalJa,
  CATEGORY_META,
  formatActor,
  formatActorNatural,
  formatAtom,
  formatStrength,
  getRuleCategory,
  normalizePenalties,
  parseAndAnalyzeLrml,
} from "../lib/lrml";
import type {
  LrmlAnalysis,
  LrmlApiResponse,
  LrmlGraphEdge,
  LrmlRuleCategory,
  LrmlV2Rule,
} from "../lib/lrml";

type ViewMode = "natural" | "matrix" | "graph" | "cards" | "predicates";

interface LrmlVisualizerProps {
  schoolCode: string;
  schoolName: string;
}

function formatDateLabel(raw: string): string {
  if (/^\d{8}$/.test(raw)) {
    return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
  }
  return raw;
}

function HighlightedQuote({ quote, vague }: { quote: string; vague?: Array<string> }) {
  if (!vague || vague.length === 0) {
    return <>{quote}</>;
  }
  const escaped = vague
    .filter((v) => v.trim().length > 0)
    .sort((a, b) => b.length - a.length)
    .map((v) => v.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (escaped.length === 0) return <>{quote}</>;
  const re = new RegExp(`(${escaped.join("|")})`, "g");
  const parts = quote.split(re);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className="lrml-vague-mark">
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  );
}

function CategoryBadge({ category }: { category: LrmlRuleCategory }) {
  const meta = CATEGORY_META[category];
  return (
    <span
      className="lrml-cat-badge"
      style={{ color: meta.color, background: meta.bg, borderColor: `${meta.color}33` }}
      title={meta.description}
    >
      <span className="lrml-cat-short">{meta.short}</span>
      <span>{meta.label}</span>
    </span>
  );
}

function RuleDetailInspector({
  rule,
  analysis,
  onSelectRule,
  onClose,
}: {
  rule: LrmlV2Rule;
  analysis: LrmlAnalysis;
  onSelectRule: (id: string) => void;
  onClose?: () => void;
}) {
  const cat = getRuleCategory(rule);
  const penalties = normalizePenalties(rule.pen);
  const incoming = analysis.edges.filter((e) => e.to === rule.id);
  const outgoing = analysis.edges.filter((e) => e.from === rule.id);

  return (
    <div className="lrml-inspector">
      <div className="lrml-inspector-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="code-mono lrml-rule-id">{rule.id}</span>
          <CategoryBadge category={cat} />
          <span className="lrml-domain-tag">{rule.dom}</span>
        </div>
        {onClose && (
          <button
            type="button"
            className="lrml-icon-btn"
            onClick={onClose}
            aria-label="詳細を閉じる"
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="lrml-inspector-meta">
        <span>主体: {formatActor(rule.b)}</span>
        {rule.aux && <span>補助: {formatActor(rule.aux)}</span>}
        <span>強度: {formatStrength(rule.str)}</span>
        {rule.sec && <span>見出し: {rule.sec}</span>}
      </div>

      <div className="lrml-formula-box">
        {rule.if && rule.if.length > 0 && (
          <div className="lrml-formula-row">
            <span className="lrml-formula-kw">IF</span>
            <div className="lrml-atom-list">
              {rule.if.map((a, i) => (
                <code key={i} className="lrml-atom">
                  {formatAtom(a)}
                </code>
              ))}
            </div>
          </div>
        )}
        {rule.or && rule.or.length > 0 && (
          <div className="lrml-formula-row">
            <span className="lrml-formula-kw">OR</span>
            <div className="lrml-atom-list">
              {rule.or.map((branch, i) => (
                <code key={i} className="lrml-atom">
                  ({branch.map(formatAtom).join(" ∧ ")})
                </code>
              ))}
            </div>
          </div>
        )}
        {rule.ex && rule.ex.length > 0 && (
          <div className="lrml-formula-row">
            <span className="lrml-formula-kw lrml-formula-kw-ex">EXCEPT</span>
            <div className="lrml-atom-list">
              {rule.ex.map((a, i) => (
                <code key={i} className="lrml-atom lrml-atom-ex">
                  {formatAtom(a)}
                </code>
              ))}
            </div>
          </div>
        )}
        {rule.viol && rule.viol.length > 0 && (
          <div className="lrml-formula-row">
            <span className="lrml-formula-kw lrml-formula-kw-viol">VIOL</span>
            <div className="lrml-atom-list">
              {rule.viol.map((vid) => (
                <button
                  key={vid}
                  type="button"
                  className="lrml-ref-chip"
                  onClick={() => onSelectRule(vid)}
                >
                  #{vid}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="lrml-formula-row">
          <span className="lrml-formula-kw lrml-formula-kw-then">THEN</span>
          <div className="lrml-atom-list">
            <code className="lrml-atom lrml-atom-then">{formatAtom(rule.then)}</code>
          </div>
        </div>
        {penalties.length > 0 && (
          <div className="lrml-formula-row">
            <span className="lrml-formula-kw lrml-formula-kw-pen">PENALTY</span>
            <div className="lrml-atom-list">
              {penalties.map((p, i) => (
                <code key={i} className="lrml-atom lrml-atom-pen">
                  {penalties.length > 1 ? `${i + 1}. ` : ""}
                  {formatAtom(p)}
                </code>
              ))}
            </div>
          </div>
        )}
      </div>

      <blockquote className="lrml-quote">
        <HighlightedQuote quote={rule.q} vague={rule.vag} />
      </blockquote>

      {rule.vag && rule.vag.length > 0 && (
        <div className="lrml-vague-row">
          <AlertTriangle size={13} />
          <span>曖昧表現: {rule.vag.join(" / ")}</span>
        </div>
      )}

      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="lrml-links-grid">
          {incoming.length > 0 && (
            <div>
              <div className="lrml-links-title">前提・上書き元 ({incoming.length})</div>
              <div className="lrml-ref-list">
                {incoming.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className="lrml-ref-chip"
                    onClick={() => onSelectRule(e.from)}
                  >
                    <span>{e.from}</span>
                    <span className="lrml-ref-rel">{e.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {outgoing.length > 0 && (
            <div>
              <div className="lrml-links-title">後続・上書き先 ({outgoing.length})</div>
              <div className="lrml-ref-list">
                {outgoing.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className="lrml-ref-chip"
                    onClick={() => onSelectRule(e.to)}
                  >
                    <span>{e.to}</span>
                    <span className="lrml-ref-rel">{e.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- View 0: Natural Language Rulebook ---------------- */

function NaturalLanguageView({
  analysis,
  onInspectRule,
}: {
  analysis: LrmlAnalysis;
  onInspectRule?: (id: string) => void;
}) {
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<LrmlRuleCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [onlyExceptionsOrVague, setOnlyExceptionsOrVague] = useState(false);
  const [expandedLogic, setExpandedLogic] = useState<Record<string, boolean>>({});

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byDomain = new Map<string, Map<string, Array<LrmlV2Rule>>>();

    for (const r of analysis.doc.r) {
      const dom = r.dom || "未分類";
      if (domainFilter !== "all" && dom !== domainFilter) continue;
      if (categoryFilter !== "all" && getRuleCategory(r) !== categoryFilter) continue;
      if (onlyExceptionsOrVague) {
        const hasEx = (r.ex && r.ex.length > 0) || (r.ov && r.ov.length > 0);
        const hasVag = r.vag && r.vag.length > 0;
        if (!hasEx && !hasVag) continue;
      }
      if (q) {
        const hay = `${r.dom} ${r.sec ?? ""} ${r.q} ${r.id}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      let secMap = byDomain.get(dom);
      if (!secMap) {
        secMap = new Map();
        byDomain.set(dom, secMap);
      }
      const sec = r.sec || "一般規定";
      const list = secMap.get(sec) ?? [];
      list.push(r);
      secMap.set(sec, list);
    }

    return Array.from(byDomain.entries()).map(([dom, secMap]) => ({
      domain: dom,
      sections: Array.from(secMap.entries()).map(([sec, rules]) => ({
        section: sec,
        rules,
      })),
    }));
  }, [analysis, domainFilter, categoryFilter, query, onlyExceptionsOrVague]);

  const toggleLogic = (id: string) => {
    setExpandedLogic((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="lrml-view-stack">
      <div className="lrml-toolbar">
        <div className="lrml-search-wrap">
          <Search size={14} className="lrml-search-icon" />
          <input
            type="search"
            className="lrml-search-input"
            placeholder="キーワードで条文を検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <select
          className="lrml-select"
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          aria-label="カテゴリで絞り込み"
        >
          <option value="all">すべてのカテゴリ ({analysis.doc.r.length}条)</option>
          {analysis.domains.map((d) => (
            <option key={d.domain} value={d.domain}>
              {d.domain} ({d.total})
            </option>
          ))}
        </select>
      </div>

      <div className="lrml-cat-pills">
        <button
          type="button"
          className={`lrml-pill ${categoryFilter === "all" ? "is-active" : ""}`}
          onClick={() => setCategoryFilter("all")}
        >
          すべて
        </button>
        {ALL_CATEGORIES.map((cat) => {
          const count = analysis.metrics.byCategory[cat];
          if (count === 0) return null;
          const meta = CATEGORY_META[cat];
          return (
            <button
              key={cat}
              type="button"
              className={`lrml-pill ${categoryFilter === cat ? "is-active" : ""}`}
              onClick={() => setCategoryFilter(cat)}
            >
              <span className="lrml-dot" style={{ background: meta.color }} />
              {meta.label} ({count})
            </button>
          );
        })}
      </div>

      {grouped.length === 0 ? (
        <div className="lrml-empty">条件に一致する条文がありません。</div>
      ) : (
        <div className="lrml-nl-doc">
          {grouped.map((domGroup) => (
            <section key={domGroup.domain} className="lrml-nl-chapter">
              <h3 className="lrml-nl-chapter-title">{domGroup.domain}</h3>
              {domGroup.sections.map((secGroup) => (
                <div key={secGroup.section} className="lrml-nl-sec">
                  <h4 className="lrml-nl-sec-heading">{secGroup.section}</h4>
                  <ol className="lrml-nl-clauses">
                    {secGroup.rules.map((rule) => {
                      const cat = getRuleCategory(rule);
                      const meta = CATEGORY_META[cat];
                      const actor = formatActorNatural(rule.b);
                      const conds = (rule.if ?? [])
                        .map(atomToNaturalJa)
                        .filter((x): x is NonNullable<typeof x> => x !== null);
                      const exceptions = (rule.ex ?? [])
                        .map(atomToNaturalJa)
                        .filter((x): x is NonNullable<typeof x> => x !== null);
                      const penalties = normalizePenalties(rule.pen)
                        .map(atomToNaturalJa)
                        .filter((x): x is NonNullable<typeof x> => x !== null);
                      const isOpen = Boolean(expandedLogic[rule.id]);

                      return (
                        <li key={rule.id} className="lrml-nl-clause">
                          <div
                            className="lrml-nl-line"
                            onClick={() => toggleLogic(rule.id)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleLogic(rule.id);
                              }
                            }}
                          >
                            {(actor !== "生徒" ||
                              conds.length > 0 ||
                              (rule.viol && rule.viol.length > 0)) && (
                              <span className="lrml-nl-lead-text">
                                {actor !== "生徒" && <span title={rule.b ?? "?s"}>{actor}は</span>}
                                {conds.length > 0 && (
                                  <>
                                    {conds.map((c, idx) => (
                                      <span key={idx}>
                                        {idx > 0 && "・"}
                                        <span className="lrml-nl-term" title={c.raw}>
                                          {c.ja}
                                        </span>
                                      </span>
                                    ))}
                                    の場合、
                                  </>
                                )}
                                {rule.viol && rule.viol.length > 0 && (
                                  <span title={`Violation(${rule.viol.join(", ")})`}>
                                    {rule.viol.map((v) => `#${v}`).join("・")}に違反した場合、
                                  </span>
                                )}
                              </span>
                            )}
                            <span
                              className={`lrml-nl-u lrml-nl-u-${cat}`}
                              title={`${rule.id}: ${formatAtom(rule.then)}`}
                            >
                              <HighlightedQuote quote={rule.q} vague={rule.vag} />
                            </span>
                            <span
                              className="lrml-nl-inline-tag"
                              style={{ color: meta.color }}
                              title={`${meta.short}: ${meta.description}`}
                            >
                              [{meta.label}]
                            </span>
                          </div>

                          {(exceptions.length > 0 ||
                            penalties.length > 0 ||
                            (rule.ov && rule.ov.length > 0)) && (
                            <div className="lrml-nl-footnotes">
                              {exceptions.length > 0 && (
                                <span>
                                  ※ ただし{" "}
                                  {exceptions.map((ex, idx) => (
                                    <span key={idx}>
                                      {idx > 0 && "、"}
                                      <span className="lrml-nl-term" title={ex.raw}>
                                        {ex.ja}
                                      </span>
                                    </span>
                                  ))}{" "}
                                  の場合を除く
                                </span>
                              )}
                              {penalties.length > 0 && (
                                <span className="lrml-nl-fn-pen">
                                  ※ 違反時：
                                  {penalties.map((p, idx) => (
                                    <span key={idx}>
                                      {idx > 0 && " → "}
                                      <span className="lrml-nl-term" title={p.raw}>
                                        {p.ja}
                                      </span>
                                    </span>
                                  ))}
                                </span>
                              )}
                              {rule.ov && rule.ov.length > 0 && (
                                <span title={`Override(${rule.ov.join(", ")})`}>
                                  ※ {rule.ov.map((id) => `#${id}`).join("・")} より優先
                                </span>
                              )}
                            </div>
                          )}

                          {isOpen && (
                            <div className="lrml-nl-drawer">
                              <div className="lrml-nl-drawer-head">
                                <span className="code-mono" style={{ fontSize: 11.5 }}>
                                  {rule.id} · {meta.label} ({meta.naturalEnding})
                                </span>
                                {onInspectRule && (
                                  <button
                                    type="button"
                                    className="lrml-nl-toggle"
                                    onClick={() => onInspectRule(rule.id)}
                                  >
                                    グラフで見る →
                                  </button>
                                )}
                              </div>
                              <div className="lrml-formula-box">
                                {rule.if && rule.if.length > 0 && (
                                  <div className="lrml-formula-row">
                                    <span className="lrml-formula-kw">IF</span>
                                    <div className="lrml-atom-list">
                                      {rule.if.map((a, i) => (
                                        <code key={i} className="lrml-atom">
                                          {formatAtom(a)}
                                        </code>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                {rule.ex && rule.ex.length > 0 && (
                                  <div className="lrml-formula-row">
                                    <span className="lrml-formula-kw lrml-formula-kw-ex">
                                      EXCEPT
                                    </span>
                                    <div className="lrml-atom-list">
                                      {rule.ex.map((a, i) => (
                                        <code key={i} className="lrml-atom lrml-atom-ex">
                                          {formatAtom(a)}
                                        </code>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                <div className="lrml-formula-row">
                                  <span className="lrml-formula-kw lrml-formula-kw-then">THEN</span>
                                  <div className="lrml-atom-list">
                                    <code className="lrml-atom lrml-atom-then">
                                      {formatAtom(rule.then)}
                                    </code>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- View 1: Inference & Override Graph ---------------- */

function GraphView({
  analysis,
  selectedRuleId,
  onSelectRule,
}: {
  analysis: LrmlAnalysis;
  selectedRuleId: string | null;
  onSelectRule: (id: string | null) => void;
}) {
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [connectedOnly, setConnectedOnly] = useState<boolean>(
    analysis.metrics.connectedRuleIds.size > 0,
  );

  const { nodes, edges, width, height } = useMemo(() => {
    const filteredRules = analysis.doc.r.filter((r) => {
      if (domainFilter !== "all" && (r.dom || "未分類") !== domainFilter) return false;
      if (connectedOnly && !analysis.metrics.connectedRuleIds.has(r.id)) return false;
      return true;
    });

    const visibleIds = new Set(filteredRules.map((r) => r.id));
    const visibleEdges = analysis.edges.filter(
      (e) => visibleIds.has(e.from) && visibleIds.has(e.to),
    );

    // Compute topological layers (BFS from in-degree 0)
    const inDeg = new Map<string, number>();
    const outAdj = new Map<string, Array<string>>();
    for (const r of filteredRules) {
      inDeg.set(r.id, 0);
      outAdj.set(r.id, []);
    }
    for (const e of visibleEdges) {
      inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
      outAdj.get(e.from)?.push(e.to);
    }

    const layerMap = new Map<string, number>();
    const queue: Array<string> = [];
    for (const r of filteredRules) {
      if ((inDeg.get(r.id) ?? 0) === 0) {
        layerMap.set(r.id, 0);
        queue.push(r.id);
      }
    }
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++]!;
      const curLayer = layerMap.get(cur) ?? 0;
      for (const next of outAdj.get(cur) ?? []) {
        const nextLayer = Math.max(layerMap.get(next) ?? 0, curLayer + 1);
        if (nextLayer <= 8) {
          layerMap.set(next, nextLayer);
        }
        const rem = (inDeg.get(next) ?? 1) - 1;
        inDeg.set(next, rem);
        if (rem === 0) queue.push(next);
      }
    }
    for (const r of filteredRules) {
      if (!layerMap.has(r.id)) layerMap.set(r.id, 0);
    }

    // Group by layer
    const byLayer = new Map<number, Array<LrmlV2Rule>>();
    for (const r of filteredRules) {
      const l = layerMap.get(r.id) ?? 0;
      const arr = byLayer.get(l) ?? [];
      arr.push(r);
      byLayer.set(l, arr);
    }

    const NODE_W = 196;
    const NODE_H = 56;
    const COL_GAP = 72;
    const ROW_GAP = 16;
    const PAD_X = 24;
    const PAD_Y = 24;

    const layers = Array.from(byLayer.keys()).sort((a, b) => a - b);
    const positionedNodes: Array<{
      rule: LrmlV2Rule;
      x: number;
      y: number;
      w: number;
      h: number;
    }> = [];
    const posMap = new Map<string, { x: number; y: number; w: number; h: number }>();

    let maxRows = 1;
    layers.forEach((layerIdx, colIdx) => {
      const list = byLayer.get(layerIdx) ?? [];
      if (list.length > maxRows) maxRows = list.length;
      list.forEach((rule, rowIdx) => {
        const x = PAD_X + colIdx * (NODE_W + COL_GAP);
        const y = PAD_Y + rowIdx * (NODE_H + ROW_GAP);
        const item = { rule, x, y, w: NODE_W, h: NODE_H };
        positionedNodes.push(item);
        posMap.set(rule.id, { x, y, w: NODE_W, h: NODE_H });
      });
    });

    const positionedEdges = visibleEdges
      .map((edge) => {
        const from = posMap.get(edge.from);
        const to = posMap.get(edge.to);
        if (!from || !to) return null;
        return { edge, from, to };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const svgW = Math.max(
      640,
      PAD_X * 2 + Math.max(1, layers.length) * (NODE_W + COL_GAP) - COL_GAP,
    );
    const svgH = Math.max(280, PAD_Y * 2 + maxRows * (NODE_H + ROW_GAP) - ROW_GAP);

    return {
      nodes: positionedNodes,
      edges: positionedEdges,
      width: svgW,
      height: svgH,
    };
  }, [analysis, domainFilter, connectedOnly]);

  const selectedRule = selectedRuleId ? (analysis.ruleMap.get(selectedRuleId) ?? null) : null;

  const edgeStroke = (type: LrmlGraphEdge["type"]) => {
    if (type === "override") return "#d97706";
    if (type === "violation") return "#dc2626";
    return "#0f766e";
  };

  return (
    <div className="lrml-view-stack">
      <div className="lrml-toolbar">
        <select
          className="lrml-select"
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          aria-label="ドメインで絞り込み"
        >
          <option value="all">すべてのドメイン ({analysis.doc.r.length})</option>
          {analysis.domains.map((d) => (
            <option key={d.domain} value={d.domain}>
              {d.domain} ({d.total})
            </option>
          ))}
        </select>

        <label className="lrml-check">
          <input
            type="checkbox"
            checked={connectedOnly}
            onChange={(e) => setConnectedOnly(e.target.checked)}
          />
          <span>接続のあるルールのみ ({analysis.metrics.connectedRuleIds.size}件)</span>
        </label>

        <div className="lrml-legend">
          <span className="lrml-legend-item">
            <span className="lrml-legend-line" style={{ background: "#0f766e" }} />
            推論チェーン
          </span>
          <span className="lrml-legend-item">
            <span
              className="lrml-legend-line"
              style={{
                background: "repeating-linear-gradient(90deg, #d97706 0 4px, transparent 4px 7px)",
              }}
            />
            上書き (Override)
          </span>
          <span className="lrml-legend-item">
            <span className="lrml-legend-line" style={{ background: "#dc2626" }} />
            違反→制裁
          </span>
        </div>
      </div>

      {nodes.length === 0 ? (
        <div className="lrml-empty">
          該当する接続ルールがありません。「接続のあるルールのみ」を外すと全ルールを表示できます。
        </div>
      ) : (
        <div className="lrml-graph-layout">
          <div className="lrml-graph-scroll">
            <svg width={width} height={height} className="lrml-svg">
              <defs>
                <marker
                  id="arrow-inference"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#0f766e" />
                </marker>
                <marker
                  id="arrow-override"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
                </marker>
                <marker
                  id="arrow-violation"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
                </marker>
              </defs>

              {edges.map(({ edge, from, to }) => {
                const isRelated =
                  !selectedRuleId || edge.from === selectedRuleId || edge.to === selectedRuleId;
                const x1 = from.x + from.w;
                const y1 = from.y + from.h / 2;
                const x2 = to.x;
                const y2 = to.y + to.h / 2;
                const dx = Math.max(32, Math.abs(x2 - x1) * 0.45);
                const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                return (
                  <path
                    key={edge.id}
                    d={d}
                    fill="none"
                    stroke={edgeStroke(edge.type)}
                    strokeWidth={isRelated ? 1.8 : 1.1}
                    strokeOpacity={isRelated ? 0.85 : 0.16}
                    strokeDasharray={edge.type === "override" ? "5 4" : undefined}
                    markerEnd={`url(#arrow-${edge.type})`}
                  />
                );
              })}

              {nodes.map(({ rule, x, y, w, h }) => {
                const cat = getRuleCategory(rule);
                const meta = CATEGORY_META[cat];
                const isSelected = rule.id === selectedRuleId;
                const label = rule.q.length > 16 ? `${rule.q.slice(0, 16)}…` : rule.q;
                const pred = formatAtom(rule.then);
                const predShort = pred.length > 22 ? `${pred.slice(0, 22)}…` : pred;
                return (
                  <g
                    key={rule.id}
                    transform={`translate(${x}, ${y})`}
                    onClick={() => onSelectRule(rule.id)}
                    style={{ cursor: "pointer" }}
                  >
                    <rect
                      width={w}
                      height={h}
                      rx={8}
                      fill="var(--surface)"
                      stroke={isSelected ? meta.color : "var(--border-strong)"}
                      strokeWidth={isSelected ? 2.2 : 1.2}
                    />
                    <rect width={5} height={h} rx={2} fill={meta.color} />
                    <text
                      x={14}
                      y={18}
                      fontSize={11}
                      fontWeight={700}
                      fill={meta.color}
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {rule.id} · {meta.short}({meta.label})
                    </text>
                    <text x={14} y={34} fontSize={11.5} fill="var(--text)">
                      {label}
                    </text>
                    <text
                      x={14}
                      y={48}
                      fontSize={10}
                      fill="var(--text-muted)"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                    >
                      {predShort}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {selectedRule && (
            <RuleDetailInspector
              rule={selectedRule}
              analysis={analysis}
              onSelectRule={(id) => onSelectRule(id)}
              onClose={() => onSelectRule(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- View 2: Structured Rule Flow Cards ---------------- */

function RuleCardsView({
  analysis,
  initialDomain,
  initialCategory,
  onClearExternalFilter,
}: {
  analysis: LrmlAnalysis;
  initialDomain: string;
  initialCategory: LrmlRuleCategory | "all";
  onClearExternalFilter: () => void;
}) {
  const [domain, setDomain] = useState<string>(initialDomain);
  const [category, setCategory] = useState<LrmlRuleCategory | "all">(initialCategory);
  const [query, setQuery] = useState<string>("");
  const [vagueOnly, setVagueOnly] = useState<boolean>(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  useEffect(() => {
    setDomain(initialDomain);
  }, [initialDomain]);

  useEffect(() => {
    setCategory(initialCategory);
  }, [initialCategory]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return analysis.doc.r.filter((r) => {
      if (domain !== "all" && (r.dom || "未分類") !== domain) return false;
      if (category !== "all" && getRuleCategory(r) !== category) return false;
      if (vagueOnly && (!r.vag || r.vag.length === 0)) return false;
      if (q) {
        const hay = `${r.id} ${r.dom} ${r.sec ?? ""} ${r.q} ${formatAtom(r.then)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analysis, domain, category, query, vagueOnly]);

  const jumpToRule = (id: string) => {
    setDomain("all");
    setCategory("all");
    setVagueOnly(false);
    setQuery("");
    onClearExternalFilter();
    setHighlightedId(id);
    setTimeout(() => {
      document.getElementById(`lrml-card-${id}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 30);
  };

  return (
    <div className="lrml-view-stack">
      <div className="lrml-toolbar">
        <div className="lrml-search-wrap">
          <Search size={14} className="lrml-search-icon" />
          <input
            type="search"
            className="lrml-search-input"
            placeholder="原文・述語・IDで検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <select
          className="lrml-select"
          value={domain}
          onChange={(e) => {
            setDomain(e.target.value);
            onClearExternalFilter();
          }}
        >
          <option value="all">すべてのドメイン ({analysis.doc.r.length})</option>
          {analysis.domains.map((d) => (
            <option key={d.domain} value={d.domain}>
              {d.domain} ({d.total})
            </option>
          ))}
        </select>

        <label className="lrml-check">
          <input
            type="checkbox"
            checked={vagueOnly}
            onChange={(e) => setVagueOnly(e.target.checked)}
          />
          <span>曖昧表現ありのみ ({analysis.metrics.vagueRules})</span>
        </label>
      </div>

      <div className="lrml-cat-pills">
        <button
          type="button"
          className={`lrml-pill ${category === "all" ? "is-active" : ""}`}
          onClick={() => {
            setCategory("all");
            onClearExternalFilter();
          }}
        >
          すべて ({analysis.doc.r.length})
        </button>
        {ALL_CATEGORIES.map((cat) => {
          const count = analysis.metrics.byCategory[cat];
          if (count === 0) return null;
          const meta = CATEGORY_META[cat];
          return (
            <button
              key={cat}
              type="button"
              className={`lrml-pill ${category === cat ? "is-active" : ""}`}
              onClick={() => {
                setCategory(cat);
                onClearExternalFilter();
              }}
            >
              <span className="lrml-dot" style={{ background: meta.color }} />
              {meta.label} ({count})
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="lrml-empty">条件に一致するルールがありません。</div>
      ) : (
        <div className="lrml-card-list">
          {filtered.map((rule) => {
            const cat = getRuleCategory(rule);
            const penalties = normalizePenalties(rule.pen);
            const isHighlighted = highlightedId === rule.id;
            return (
              <article
                key={rule.id}
                id={`lrml-card-${rule.id}`}
                className={`lrml-rule-card ${isHighlighted ? "is-highlighted" : ""}`}
              >
                <div className="lrml-card-head">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span className="code-mono lrml-rule-id">{rule.id}</span>
                    <CategoryBadge category={cat} />
                    <span className="lrml-domain-tag">{rule.dom}</span>
                    {rule.sec && <span className="lrml-sec-tag">{rule.sec}</span>}
                  </div>
                  <div className="lrml-card-actors">
                    {formatActor(rule.b)}
                    {rule.aux ? ` / ${formatActor(rule.aux)}` : ""}
                  </div>
                </div>

                <div className="lrml-flow-strip">
                  <div className="lrml-flow-conds">
                    {rule.if && rule.if.length > 0 ? (
                      rule.if.map((a, i) => (
                        <code key={i} className="lrml-atom">
                          {formatAtom(a)}
                        </code>
                      ))
                    ) : (
                      <span className="lrml-uncond">無条件</span>
                    )}
                    {rule.ex &&
                      rule.ex.map((a, i) => (
                        <code key={`ex-${i}`} className="lrml-atom lrml-atom-ex">
                          EXCEPT {formatAtom(a)}
                        </code>
                      ))}
                  </div>
                  <ArrowRight size={14} className="lrml-flow-arrow" />
                  <div className="lrml-flow-then">
                    <code className="lrml-atom lrml-atom-then">{formatAtom(rule.then)}</code>
                    {penalties.map((p, i) => (
                      <code key={`pen-${i}`} className="lrml-atom lrml-atom-pen">
                        制裁: {formatAtom(p)}
                      </code>
                    ))}
                  </div>
                </div>

                <blockquote className="lrml-quote">
                  <HighlightedQuote quote={rule.q} vague={rule.vag} />
                </blockquote>

                {((rule.ov && rule.ov.length > 0) ||
                  (rule.viol && rule.viol.length > 0) ||
                  (rule.vag && rule.vag.length > 0)) && (
                  <div className="lrml-card-foot">
                    {rule.ov?.map((id) => (
                      <button
                        key={`ov-${id}`}
                        type="button"
                        className="lrml-ref-chip"
                        onClick={() => jumpToRule(id)}
                      >
                        上書き → #{id}
                      </button>
                    ))}
                    {rule.viol?.map((id) => (
                      <button
                        key={`viol-${id}`}
                        type="button"
                        className="lrml-ref-chip"
                        onClick={() => jumpToRule(id)}
                      >
                        違反元 ← #{id}
                      </button>
                    ))}
                    {rule.vag && rule.vag.length > 0 && (
                      <span className="lrml-vague-inline">
                        <AlertTriangle size={12} />
                        曖昧: {rule.vag.join("・")}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- View 3: Deontic Matrix & Vagueness ---------------- */

function MatrixView({
  analysis,
  onDrillDown,
}: {
  analysis: LrmlAnalysis;
  onDrillDown: (domain: string, category: LrmlRuleCategory | "all") => void;
}) {
  const maxCell = useMemo(() => {
    let m = 1;
    for (const d of analysis.domains) {
      for (const cat of ALL_CATEGORIES) {
        if (d.counts[cat] > m) m = d.counts[cat];
      }
    }
    return m;
  }, [analysis]);

  const activeCategories = ALL_CATEGORIES.filter((c) => analysis.metrics.byCategory[c] > 0);

  return (
    <div className="lrml-view-stack">
      <div className="lrml-kpi-grid">
        <div className="lrml-kpi">
          <div className="lrml-kpi-label">総ルール数</div>
          <div className="lrml-kpi-val">{analysis.metrics.totalRules}</div>
        </div>
        <div className="lrml-kpi">
          <div className="lrml-kpi-label">推論チェーン</div>
          <div className="lrml-kpi-val">{analysis.metrics.inferenceEdges}</div>
        </div>
        <div className="lrml-kpi">
          <div className="lrml-kpi-label">上書き / 違反リンク</div>
          <div className="lrml-kpi-val">
            {analysis.metrics.overrideEdges} / {analysis.metrics.violationEdges}
          </div>
        </div>
        <div className="lrml-kpi">
          <div className="lrml-kpi-label">曖昧表現を含むルール</div>
          <div className="lrml-kpi-val">{analysis.metrics.vagueRules}</div>
        </div>
        <div className="lrml-kpi">
          <div className="lrml-kpi-label">述語再利用</div>
          <div className="lrml-kpi-val">
            {analysis.metrics.reusedPredicates} / {analysis.metrics.uniquePredicates}
          </div>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table lrml-matrix-table">
          <thead>
            <tr>
              <th>ドメイン</th>
              <th>構成比</th>
              {activeCategories.map((cat) => (
                <th key={cat} style={{ textAlign: "center" }}>
                  {CATEGORY_META[cat].label} ({cat})
                </th>
              ))}
              <th style={{ textAlign: "right" }}>合計</th>
            </tr>
          </thead>
          <tbody>
            {analysis.domains.map((d) => (
              <tr key={d.domain}>
                <td>
                  <button
                    type="button"
                    className="lrml-link-btn"
                    onClick={() => onDrillDown(d.domain, "all")}
                  >
                    {d.domain}
                  </button>
                </td>
                <td style={{ width: 140 }}>
                  <div className="lrml-stack-bar" title={`${d.domain}: ${d.total}件`}>
                    {activeCategories.map((cat) => {
                      const cnt = d.counts[cat];
                      if (cnt === 0) return null;
                      return (
                        <span
                          key={cat}
                          style={{
                            width: `${(cnt / d.total) * 100}%`,
                            background: CATEGORY_META[cat].color,
                          }}
                        />
                      );
                    })}
                  </div>
                </td>
                {activeCategories.map((cat) => {
                  const cnt = d.counts[cat];
                  const alpha = cnt === 0 ? 0 : 0.1 + (cnt / maxCell) * 0.35;
                  return (
                    <td key={cat} style={{ textAlign: "center", padding: 4 }}>
                      {cnt > 0 ? (
                        <button
                          type="button"
                          className="lrml-heat-cell"
                          style={{
                            background: `${CATEGORY_META[cat].color}${Math.round(alpha * 255)
                              .toString(16)
                              .padStart(2, "0")}`,
                            color: "var(--text)",
                          }}
                          onClick={() => onDrillDown(d.domain, cat)}
                        >
                          {cnt}
                        </button>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>–</span>
                      )}
                    </td>
                  );
                })}
                <td style={{ textAlign: "right", fontWeight: 600 }}>{d.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {analysis.vagueItems.length > 0 && (
        <div className="lrml-vague-section">
          <h3 className="lrml-subhead">
            <AlertTriangle size={15} />
            抽出された曖昧・裁量表現 ({analysis.vagueItems.length}件)
          </h3>
          <div className="lrml-vague-grid">
            {analysis.vagueItems.slice(0, 24).map((item, idx) => (
              <div key={`${item.ruleId}-${idx}`} className="lrml-vague-card">
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <mark className="lrml-vague-mark">{item.phrase}</mark>
                  <span className="lrml-domain-tag">{item.domain}</span>
                  <span className="code-mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {item.ruleId}
                  </span>
                </div>
                <p className="lrml-vague-quote">{item.quote}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- View 4: Predicate Explorer ---------------- */

function PredicatesView({
  analysis,
  onSelectRuleInGraph,
}: {
  analysis: LrmlAnalysis;
  onSelectRuleInGraph: (id: string) => void;
}) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return analysis.predicates.slice(0, 80);
    return analysis.predicates.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 80);
  }, [analysis, query]);

  return (
    <div className="lrml-view-stack">
      <div className="lrml-toolbar">
        <div className="lrml-search-wrap">
          <Search size={14} className="lrml-search-icon" />
          <input
            type="search"
            className="lrml-search-input"
            placeholder="述語名 (例: is_winter_period, has_permission) を検索..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
          全 {analysis.predicates.length} 述語（再利用 {analysis.metrics.reusedPredicates} 件）
        </span>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>述語 (sr:*)</th>
              <th>定義・帰結 (THEN)</th>
              <th>参照・条件 (IF / OR / EX)</th>
              <th style={{ textAlign: "right" }}>出現</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => (
              <tr key={p.name}>
                <td>
                  <code className="lrml-atom">{p.name}</code>
                </td>
                <td>
                  <div className="lrml-ref-list">
                    {p.producers.length === 0 ? (
                      <span style={{ color: "var(--text-muted)" }}>–</span>
                    ) : (
                      p.producers.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className="lrml-ref-chip"
                          onClick={() => onSelectRuleInGraph(id)}
                        >
                          {id}
                        </button>
                      ))
                    )}
                  </div>
                </td>
                <td>
                  <div className="lrml-ref-list">
                    {p.consumers.length === 0 ? (
                      <span style={{ color: "var(--text-muted)" }}>–</span>
                    ) : (
                      p.consumers.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className="lrml-ref-chip"
                          onClick={() => onSelectRuleInGraph(id)}
                        >
                          {id}
                        </button>
                      ))
                    )}
                  </div>
                </td>
                <td style={{ textAlign: "right", fontWeight: 600 }}>{p.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- Main Exported Component ---------------- */

export function LrmlVisualizer({ schoolCode, schoolName }: LrmlVisualizerProps) {
  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState<Array<{ date: string; filename: string }>>([]);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [xml, setXml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>("natural");
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(null);
  const [cardsDomain, setCardsDomain] = useState<string>("all");
  const [cardsCategory, setCardsCategory] = useState<LrmlRuleCategory | "all">("all");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFromApi = async (date?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = date ? `?date=${encodeURIComponent(date)}` : "";
      const res = await fetch(`/api/schools/${encodeURIComponent(schoolCode)}/lrml${qs}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as LrmlApiResponse;
      setVersions(data.versions ?? []);
      setActiveDate(data.activeDate ?? null);
      setXml(data.available ? data.xml : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "読み込みに失敗しました");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFromApi();
  }, [schoolCode]);

  const analysis = useMemo(() => {
    if (!xml) return null;
    try {
      return parseAndAnalyzeLrml(xml);
    } catch {
      return null;
    }
  }, [xml]);

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setXml(text);
    setActiveDate(file.name.replace(/\.xml$/, ""));
    setError(null);
  };

  if (loading || error || !analysis) {
    return null;
  }

  const activeVersion = versions.find((v) => v.date === activeDate) ?? versions[0] ?? null;
  const githubLrmlUrl = activeVersion
    ? `https://github.com/nakasyou/highschoolanalysis/blob/main/data/lrml/${encodeURIComponent(schoolCode)}/${encodeURIComponent(activeVersion.filename)}`
    : null;

  return (
    <section className="detail-section lrml-section">
      <div className="lrml-header">
        <h2 className="detail-section-title" style={{ marginBottom: 0 }}>
          校則の論理構造
        </h2>
        <div className="lrml-header-actions">
          {versions.length > 1 && activeDate && (
            <select
              className="lrml-select"
              value={activeDate}
              onChange={(e) => void loadFromApi(e.target.value)}
              aria-label="スナップショット日付"
            >
              {versions.map((v) => (
                <option key={v.date} value={v.date}>
                  {formatDateLabel(v.date)}
                </option>
              ))}
            </select>
          )}
          {githubLrmlUrl && (
            <a
              href={githubLrmlUrl}
              target="_blank"
              rel="noreferrer"
              className="lrml-upload-btn"
              style={{ textDecoration: "none" }}
            >
              LegalRuleMLを開く
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <NaturalLanguageView analysis={analysis} />
    </section>
  );
}
