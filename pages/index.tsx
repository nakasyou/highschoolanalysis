import { Link, useRouter } from "@void/react";
import { Columns3, ExternalLink, RotateCcw, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { routeUrl } from "void/routes";
import { AttributeValue } from "../src/components/AttributeValue";
import { JapanBlackScoreMap } from "../src/components/JapanBlackScoreMap";
import { ScoreCharts } from "../src/components/ScoreCharts";
import { Button } from "../src/components/ui/Button";
import { Checkbox } from "../src/components/ui/Checkbox";
import { Select } from "../src/components/ui/Select";
import { getNormalizedValueMeta } from "../src/lib/attributes";
import { prepareSchoolQuery, scoreSchoolFields } from "../src/lib/school-search";
import type { Props } from "./index.server";

const SUMMARY_COLUMNS = [
  { key: "uniform_gender_choice", label: "スラックス選択" },
  { key: "hair_dye", label: "髪染め" },
  { key: "smartphone", label: "スマホ" },
  { key: "part_time_job", label: "アルバイト" },
  { key: "outerwear", label: "防寒着" },
] as const;

const MAX_COMPARE = 6;

export default function HomePage({
  schools,
  attributes,
  prefectures,
  prefectureScoresByMetric,
  initialRankings,
  initialFilter,
}: Props) {
  const router = useRouter();
  const [query, setQuery] = useState(initialFilter.q);
  const [prefecture, setPrefecture] = useState(initialFilter.prefecture);
  const [attrKey, setAttrKey] = useState(initialFilter.attrKey);
  const [attrValue, setAttrValue] = useState(initialFilter.attrValue);
  const [selectedCodes, setSelectedCodes] = useState<Array<string>>([]);

  const selectedDef = useMemo(
    () => attributes.find((a) => a.key === attrKey),
    [attributes, attrKey],
  );

  const filteredSchools = useMemo(() => {
    const preparedQuery = prepareSchoolQuery(query);
    const matched: Array<{ school: (typeof schools)[number]; score: number }> = [];

    for (const school of schools) {
      if (prefecture !== "all" && school.prefecture !== prefecture) {
        continue;
      }
      if (attrKey !== "all") {
        const attr = school.attributes[attrKey];
        if (!attr) {
          continue;
        }
        if (attrValue !== "all" && attr.normalizedValue !== attrValue) {
          continue;
        }
      }
      if (preparedQuery) {
        const score = scoreSchoolFields(school, preparedQuery);
        if (score < 0) {
          continue;
        }
        matched.push({ school, score });
      } else {
        matched.push({ school, score: 0 });
      }
    }

    if (preparedQuery) {
      matched.sort(
        (a, b) => a.score - b.score || a.school.name.localeCompare(b.school.name, "ja"),
      );
    }

    return matched.map((m) => m.school);
  }, [schools, prefecture, query, attrKey, attrValue]);

  const schoolByCode = useMemo(() => new Map(schools.map((s) => [s.schoolCode, s])), [schools]);

  const hasActiveFilter =
    query.trim() !== "" || prefecture !== "all" || attrKey !== "all" || attrValue !== "all";

  function toggleSelect(code: string) {
    setSelectedCodes((prev) => {
      if (prev.includes(code)) {
        return prev.filter((c) => c !== code);
      }
      if (prev.length >= MAX_COMPARE) {
        return prev;
      }
      return [...prev, code];
    });
  }

  function resetFilters() {
    setQuery("");
    setPrefecture("all");
    setAttrKey("all");
    setAttrValue("all");
  }

  function openCompare() {
    if (selectedCodes.length === 0) {
      return;
    }
    void router.visit({
      pathname: "/compare",
      query: { codes: selectedCodes.join(",") },
    });
  }

  const prefectureOptions = [
    { value: "all", label: "すべての都道府県" },
    ...prefectures.map((p) => ({ value: p.slug, label: `${p.name} (${p.count})` })),
  ];

  const attrKeyOptions = [
    { value: "all", label: "項目で絞込" },
    ...attributes.map((a) => ({ value: a.key, label: a.label })),
  ];

  const attrValueOptions = [
    { value: "all", label: "すべての判定" },
    ...(selectedDef?.enumValues ?? []).map((val) => ({
      value: val,
      label: getNormalizedValueMeta(val).label,
    })),
  ];

  return (
    <>
      <section className="hero-section">
        <h1 className="hero-title">
          Independent
          <br />
          analysis of Schools
        </h1>
        <p className="hero-subtitle">
          Understand the school landscape to choose the best school and prefecture for your use case
        </p>
      </section>

      <ScoreCharts initialRankings={initialRankings} />

      <JapanBlackScoreMap
        scoresByMetric={prefectureScoresByMetric}
        selectedPrefecture={prefecture}
        onSelectPrefecture={setPrefecture}
      />

      <div className="page-head">
        <div>
          <h2 className="page-title">高校の校則一覧</h2>
          <p className="page-meta">
            {filteredSchools.length}校
            {selectedCodes.length > 0 ? ` · ${selectedCodes.length}校を選択中` : ""}
          </p>
        </div>
      </div>

      <div className="toolbar" role="search" aria-label="学校検索・絞り込み">
        <div className="search-input-wrap">
          <Search size={15} strokeWidth={1.8} className="search-input-icon" aria-hidden="true" />
          <input
            type="search"
            className="ui-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="学校名・自治体・学校コードで検索"
            aria-label="学校名・自治体・学校コードで検索"
          />
        </div>

        <Select
          value={prefecture}
          onValueChange={setPrefecture}
          options={prefectureOptions}
          ariaLabel="都道府県"
        />

        <Select
          value={attrKey}
          onValueChange={(next) => {
            setAttrKey(next);
            setAttrValue("all");
          }}
          options={attrKeyOptions}
          ariaLabel="校則項目"
        />

        {attrKey !== "all" && (
          <Select
            value={attrValue}
            onValueChange={setAttrValue}
            options={attrValueOptions}
            ariaLabel="項目の判定値"
          />
        )}

        {hasActiveFilter && (
          <Button variant="ghost" onClick={resetFilters}>
            <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
            リセット
          </Button>
        )}
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 42 }}>比較</th>
              <th style={{ minWidth: 220 }}>学校</th>
              {SUMMARY_COLUMNS.map((col) => (
                <th key={col.key}>{col.label}</th>
              ))}
              <th style={{ width: 76 }}>引用元</th>
              <th style={{ width: 72 }}>詳細</th>
            </tr>
          </thead>
          <tbody>
            {filteredSchools.length === 0 ? (
              <tr>
                <td colSpan={SUMMARY_COLUMNS.length + 4} className="empty-inline">
                  <div>条件に一致する学校がありません。</div>
                  <div style={{ marginTop: 10 }}>
                    <Link href="/submit" className="ui-btn ui-btn-primary ui-btn-sm" prefetch>
                      校則を投稿する
                    </Link>
                  </div>
                </td>
              </tr>
            ) : (
              filteredSchools.map((school) => {
                const checked = selectedCodes.includes(school.schoolCode);
                const disabled = !checked && selectedCodes.length >= MAX_COMPARE;
                const detailHref = routeUrl("/schools/[code]", {
                  params: { code: school.schoolCode },
                });
                const citationUrl = school.kousokuUrl ?? school.citations[0]?.sourceUrl ?? null;

                return (
                  <tr
                    key={school.schoolCode}
                    data-selected={checked}
                    onClick={() => toggleSelect(school.schoolCode)}
                    style={{ cursor: "pointer" }}
                  >
                    <td>
                      <Checkbox
                        checked={checked}
                        disabled={disabled}
                        onClick={(e) => e.stopPropagation()}
                        onCheckedChange={() => toggleSelect(school.schoolCode)}
                        ariaLabel={`${school.name}を比較に追加`}
                      />
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Link href={detailHref} className="school-cell-name" prefetch>
                        {school.name}
                      </Link>
                      <div className="school-cell-sub">
                        {school.prefectureName}
                        {school.municipality ? ` ${school.municipality}` : ""}
                      </div>
                    </td>
                    {SUMMARY_COLUMNS.map((col) => (
                      <td key={col.key}>
                        <AttributeValue attribute={school.attributes[col.key]} />
                      </td>
                    ))}
                    <td onClick={(e) => e.stopPropagation()}>
                      {citationUrl ? (
                        <a
                          href={citationUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="citation-link"
                          title="引用元ページを開く"
                        >
                          出典
                          <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="page-meta">—</span>
                      )}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Link href={detailHref} className="ui-btn ui-btn-outline ui-btn-sm" prefetch>
                        詳細
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        className="compare-tray"
        data-open={selectedCodes.length > 0}
        role="region"
        aria-label="比較選択中の学校"
      >
        <div className="compare-tray-list">
          {selectedCodes.map((code) => {
            const s = schoolByCode.get(code);
            return (
              <span key={code} className="selected-school-pill">
                {s?.name ?? code}
                <button
                  type="button"
                  onClick={() => toggleSelect(code)}
                  aria-label={`${s?.name ?? code}を選択解除`}
                >
                  <X size={13} strokeWidth={2} aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <Button variant="ghost" size="sm" onClick={() => setSelectedCodes([])}>
            解除
          </Button>
          <Button variant="primary" size="sm" onClick={openCompare}>
            <Columns3 size={14} strokeWidth={2} aria-hidden="true" />
            {selectedCodes.length}校を比較
          </Button>
        </div>
      </div>
    </>
  );
}
