import { Link } from "@void/react";
import { ArrowLeft, Columns3, ExternalLink, FileQuestion, Pencil, Upload } from "lucide-react";
import { useMemo } from "react";
import { AttributeValue } from "../../src/components/AttributeValue";
import { LrmlVisualizer } from "../../src/components/LrmlVisualizer";
import { buttonClassName } from "../../src/components/ui/Button";
import type { AttributeDefinitionRow } from "../../src/server/schools";
import type { Props } from "./[code].server";

const OWNER_LABELS: Record<string, string> = {
  public: "公立",
  national: "国立",
  private: "私立",
  unknown: "不明",
};

const GENDER_LABELS: Record<string, string> = {
  coed: "共学",
  coeducational: "共学",
  boys: "男子校",
  male: "男子校",
  girls: "女子校",
  female: "女子校",
  unknown: "不明",
};

export default function SchoolDetailPage({ school, attributes }: Props) {
  const grouped = useMemo(() => {
    const groups: Array<{
      category: string;
      categoryLabel: string;
      items: Array<AttributeDefinitionRow>;
    }> = [];
    const byCat = new Map<string, (typeof groups)[number]>();
    for (const def of attributes) {
      let g = byCat.get(def.category);
      if (!g) {
        g = { category: def.category, categoryLabel: def.categoryLabel, items: [] };
        byCat.set(def.category, g);
        groups.push(g);
      }
      g.items.push(def);
    }
    return groups;
  }, [attributes]);

  const hasRuleData = useMemo(() => {
    if (!school) {
      return false;
    }
    return (
      Object.keys(school.attributes).length > 0 ||
      school.scores.length > 0 ||
      school.citations.some((c) => c.sourceType === "kousoku_org")
    );
  }, [school]);

  if (!school) {
    return (
      <div className="empty-inline">
        <p style={{ margin: "0 0 12px" }}>指定された学校が見つかりません。</p>
        <Link href="/" className={buttonClassName({ variant: "outline" })}>
          <ArrowLeft size={15} strokeWidth={1.8} aria-hidden="true" />
          一覧に戻る
        </Link>
      </div>
    );
  }

  return (
    <>
      <div style={{ marginBottom: 12, marginLeft: -10 }}>
        <Link href="/" className={buttonClassName({ variant: "ghost", size: "sm" })} prefetch>
          <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
          一覧に戻る
        </Link>
      </div>

      <div className="page-head">
        <div>
          <h1 className="page-title">{school.name}</h1>
          <p className="page-meta">
            {school.prefectureName}
            {school.municipality ? ` ${school.municipality}` : ""} ·{" "}
            {OWNER_LABELS[school.ownerType] ?? school.ownerType}
            {school.genderType && school.genderType !== "unknown"
              ? ` · ${GENDER_LABELS[school.genderType] ?? school.genderType}`
              : ""}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link
            href="/submit"
            data={{ code: school.schoolCode }}
            className={buttonClassName({ variant: "outline" })}
            prefetch
          >
            <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
            内容を訂正
          </Link>
          <Link
            href="/compare"
            data={{ codes: school.schoolCode }}
            className={buttonClassName({ variant: "primary" })}
            prefetch
          >
            <Columns3 size={15} strokeWidth={1.8} aria-hidden="true" />
            他校と比較する
          </Link>
        </div>
      </div>

      <div className="detail-grid">
        <div>
          {hasRuleData ? (
            grouped.map((group) => (
              <section key={group.category} className="detail-section">
                <h2 className="detail-section-title">{group.categoryLabel}</h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <tbody>
                      {group.items.map((def) => (
                        <tr key={def.key}>
                          <td style={{ width: 200, fontWeight: 500 }}>{def.label}</td>
                          <td>
                            <AttributeValue attribute={school.attributes[def.key]} showSummary />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          ) : (
            <div
              className="empty-inline"
              style={{
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-lg, 10px)",
                background: "var(--surface)",
                padding: "40px 24px",
                display: "grid",
                gap: 12,
                justifyItems: "center",
              }}
            >
              <FileQuestion
                size={28}
                strokeWidth={1.6}
                style={{ color: "var(--text-muted)" }}
                aria-hidden="true"
              />
              <div style={{ display: "grid", gap: 4 }}>
                <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "var(--text)" }}>
                  校則データがありません
                </p>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)" }}>
                  この学校の校則はまだ登録されていません。生徒手帳や校則の資料をお持ちでしたら、ぜひ投稿にご協力ください。
                </p>
              </div>
              <div style={{ marginTop: 4 }}>
                <Link
                  href="/submit"
                  data={{ code: school.schoolCode }}
                  className={buttonClassName({ variant: "primary" })}
                  prefetch
                >
                  <Upload size={15} strokeWidth={1.8} aria-hidden="true" />
                  校則資料を投稿する
                </Link>
              </div>
            </div>
          )}
        </div>

        <aside className="detail-side">
          <dl className="kv-list">
            <div className="kv-row">
              <dt>学校コード</dt>
              <dd className="code-mono">{school.schoolCode}</dd>
            </div>
            <div className="kv-row">
              <dt>都道府県</dt>
              <dd>{school.prefectureName}</dd>
            </div>
            {school.municipality && (
              <div className="kv-row">
                <dt>自治体</dt>
                <dd>{school.municipality}</dd>
              </div>
            )}
            {school.address && (
              <div className="kv-row kv-row-stack">
                <dt>所在地</dt>
                <dd>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(school.address)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="citation-link citation-link-wrap"
                  >
                    <span>{school.address}</span>
                    <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                  </a>
                </dd>
              </div>
            )}
            <div className="kv-row">
              <dt>設置区分</dt>
              <dd>{OWNER_LABELS[school.ownerType] ?? school.ownerType}</dd>
            </div>
            {school.genderType && school.genderType !== "unknown" && (
              <div className="kv-row">
                <dt>共学区分</dt>
                <dd>{GENDER_LABELS[school.genderType] ?? school.genderType}</dd>
              </div>
            )}
          </dl>

          <hr className="divider" />

          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" }}>
              引用元リンク
            </div>
            {school.citations.map((c) =>
              c.sourceUrl ? (
                <a
                  key={c.id}
                  href={c.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="citation-link"
                >
                  {c.sourceType === "kousoku_org"
                    ? "全国校則一覧 (kousoku.org)"
                    : c.sourceType === "minkou_review"
                      ? "みんなの高校情報 (minkou.jp)"
                      : (c.title ?? "出典")}
                  <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                </a>
              ) : null,
            )}
            {school.citations.length === 0 && school.kousokuUrl && (
              <a
                href={school.kousokuUrl}
                target="_blank"
                rel="noreferrer"
                className="citation-link"
              >
                全国校則一覧 (kousoku.org)
                <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
              </a>
            )}
            {school.minkouUrl &&
              !school.citations.some((c) => c.sourceType === "minkou_review") && (
                <a
                  href={school.minkouUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="citation-link"
                >
                  みんなの高校情報 (minkou.jp)
                  <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                </a>
              )}
            <a
              href="https://www.mext.go.jp/b_menu/toukei/mext_01087.html"
              target="_blank"
              rel="noreferrer"
              className="citation-link"
            >
              文部科学省 学校コード (mext.go.jp)
              <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
            </a>
          </div>
        </aside>
      </div>

      <LrmlVisualizer schoolCode={school.schoolCode} schoolName={school.name} />
    </>
  );
}
