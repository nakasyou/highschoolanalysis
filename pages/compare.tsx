import { Link, useRouter } from "@void/react";
import { ExternalLink, Plus, X } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { routeUrl } from "void/routes";
import { AttributeValue } from "../src/components/AttributeValue";
import { Button } from "../src/components/ui/Button";
import { Checkbox } from "../src/components/ui/Checkbox";
import { Select } from "../src/components/ui/Select";
import type { AttributeDefinitionRow } from "../src/server/schools";
import type { Props } from "./compare.server";

const MAX_COMPARE = 6;

export default function ComparePage({ selectedSchools, allSchools, attributes }: Props) {
  const router = useRouter();
  const [diffOnly, setDiffOnly] = useState(false);
  const [pickerValue, setPickerValue] = useState("");

  const selectedCodes = selectedSchools.map((s) => s.schoolCode);
  const availableToAdd = useMemo(
    () => allSchools.filter((s) => !selectedCodes.includes(s.schoolCode)),
    [allSchools, selectedCodes],
  );

  function updateCodes(nextCodes: Array<string>) {
    if (nextCodes.length > 0) {
      void router.visit(
        { pathname: "/compare", query: { codes: nextCodes.join(",") } },
        { preserveScroll: true },
      );
    } else {
      void router.visit("/compare", { preserveScroll: true });
    }
  }

  function addSchool(code: string) {
    if (!code || selectedCodes.includes(code) || selectedCodes.length >= MAX_COMPARE) {
      return;
    }
    setPickerValue("");
    updateCodes([...selectedCodes, code]);
  }

  function removeSchool(code: string) {
    updateCodes(selectedCodes.filter((c) => c !== code));
  }

  const groupedAttributes = useMemo(() => {
    const groups: Array<{
      category: string;
      categoryLabel: string;
      items: Array<AttributeDefinitionRow & { hasDiff: boolean }>;
    }> = [];
    const byCat = new Map<string, (typeof groups)[number]>();

    for (const def of attributes) {
      const values = new Set(
        selectedSchools.map((s) => s.attributes[def.key]?.normalizedValue ?? "unspecified"),
      );
      const hasDiff = selectedSchools.length > 1 && values.size > 1;
      if (diffOnly && !hasDiff) {
        continue;
      }

      let group = byCat.get(def.category);
      if (!group) {
        group = { category: def.category, categoryLabel: def.categoryLabel, items: [] };
        byCat.set(def.category, group);
        groups.push(group);
      }
      group.items.push({ ...def, hasDiff });
    }
    return groups;
  }, [attributes, selectedSchools, diffOnly]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">校則の比較</h1>
          <p className="page-meta">
            {selectedSchools.length}校を比較中 (最大{MAX_COMPARE}校)
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              fontSize: 13.5,
              cursor: "pointer",
              userSelect: "none",
            }}
          >
            <Checkbox
              checked={diffOnly}
              onCheckedChange={setDiffOnly}
              ariaLabel="差分のある項目のみ表示"
            />
            差分のある項目のみ
          </label>

          {availableToAdd.length > 0 && selectedSchools.length < MAX_COMPARE && (
            <Select
              value={pickerValue}
              onValueChange={addSchool}
              placeholder="学校を追加..."
              ariaLabel="比較する学校を追加"
              options={availableToAdd.map((s) => ({
                value: s.schoolCode,
                label: `${s.name} (${s.prefectureName})`,
              }))}
            />
          )}
        </div>
      </div>

      {selectedSchools.length === 0 ? (
        <div className="table-wrap empty-inline">
          <p style={{ margin: "0 0 12px" }}>比較する学校が選択されていません。</p>
          {availableToAdd.length > 0 && (
            <Button
              variant="primary"
              onClick={() => updateCodes(allSchools.slice(0, 3).map((s) => s.schoolCode))}
            >
              <Plus size={15} strokeWidth={2} aria-hidden="true" />
              サンプル3校で比較する
            </Button>
          )}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="compare-matrix">
            <thead>
              <tr>
                <th className="col-label">項目</th>
                {selectedSchools.map((school) => (
                  <th key={school.schoolCode} className="col-school">
                    <div className="compare-school-head">
                      <div>
                        <Link
                          href={routeUrl("/schools/[code]", {
                            params: { code: school.schoolCode },
                          })}
                          className="compare-school-title"
                          prefetch
                        >
                          {school.name}
                        </Link>
                        <div className="school-cell-sub">
                          {school.prefectureName}
                          {school.municipality ? ` ${school.municipality}` : ""}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() => removeSchool(school.schoolCode)}
                        aria-label={`${school.name}を比較から外す`}
                      >
                        <X size={14} strokeWidth={2} aria-hidden="true" />
                      </Button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groupedAttributes.length === 0 ? (
                <tr>
                  <td colSpan={selectedSchools.length + 1} className="empty-inline">
                    選択中の学校間で差分のある項目はありません。
                  </td>
                </tr>
              ) : (
                groupedAttributes.map((group) => (
                  <Fragment key={group.category}>
                    <tr className="compare-category-row">
                      <td colSpan={selectedSchools.length + 1}>{group.categoryLabel}</td>
                    </tr>
                    {group.items.map((attr) => (
                      <tr key={attr.key} className={attr.hasDiff ? "compare-row-diff" : undefined}>
                        <td className="col-label">
                          <div>{attr.label}</div>
                        </td>
                        {selectedSchools.map((school) => (
                          <td key={`${attr.key}-${school.schoolCode}`}>
                            <AttributeValue attribute={school.attributes[attr.key]} showSummary />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))
              )}

              <tr className="compare-category-row">
                <td colSpan={selectedSchools.length + 1}>引用元・出典</td>
              </tr>
              <tr>
                <td className="col-label">原文リンク</td>
                {selectedSchools.map((school) => (
                  <td key={`cite-${school.schoolCode}`}>
                    <div style={{ display: "grid", gap: 6 }}>
                      {school.citations.length > 0 ? (
                        school.citations.map((c) =>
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
                                  : (c.title ?? "出典リンク")}
                              <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                            </a>
                          ) : null,
                        )
                      ) : school.kousokuUrl ? (
                        <a
                          href={school.kousokuUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="citation-link"
                        >
                          全国校則一覧 (kousoku.org)
                          <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="page-meta">—</span>
                      )}
                    </div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
