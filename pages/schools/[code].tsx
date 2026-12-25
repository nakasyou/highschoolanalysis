import { Link } from "@void/react";
import { ArrowLeft, Columns3, ExternalLink } from "lucide-react";
import { useMemo } from "react";
import { AttributeValue } from "../../src/components/AttributeValue";
import { buttonClassName } from "../../src/components/ui/Button";
import type { AttributeDefinitionRow } from "../../src/server/schools";
import type { Props } from "./[code].server";

const OWNER_LABELS: Record<string, string> = {
  public: "公立",
  national: "国立",
  private: "私立",
};

const GENDER_LABELS: Record<string, string> = {
  coeducational: "共学",
  male: "男子校",
  female: "女子校",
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
            {OWNER_LABELS[school.ownerType] ?? school.ownerType} ·{" "}
            {GENDER_LABELS[school.genderType] ?? school.genderType}
          </p>
        </div>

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

      <div className="detail-grid">
        <div>
          {grouped.map((group) => (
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
          ))}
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
            <div className="kv-row">
              <dt>設置区分</dt>
              <dd>{OWNER_LABELS[school.ownerType] ?? school.ownerType}</dd>
            </div>
            <div className="kv-row">
              <dt>共学区分</dt>
              <dd>{GENDER_LABELS[school.genderType] ?? school.genderType}</dd>
            </div>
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
          </div>
        </aside>
      </div>
    </>
  );
}
