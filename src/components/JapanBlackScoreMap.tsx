import japanMap from "@svg-maps/japan";
import { useMemo, useRef, useState } from "react";
import { PREFECTURES } from "../lib/prefectures";
import type { PrefectureScoreAverage } from "../server/schools";

interface MetricOption {
  key: string;
  label: string;
  description: string;
  swatchColor: string;
}

const METRIC_OPTIONS: ReadonlyArray<MetricOption> = [
  {
    key: "black_score",
    label: "Black Score",
    description: "4指標の平均スコア (0–100)",
    swatchColor: "#7c3aed",
  },
  {
    key: "gender_gap_score",
    label: "Gender Gap",
    description: "男女規定の非対称性スコア (0–100)",
    swatchColor: "#eab308",
  },
  {
    key: "privacy_intervention_score",
    label: "Privacy Intervention",
    description: "プライバシー介入スコア (0–100)",
    swatchColor: "#f97316",
  },
];

interface JapanBlackScoreMapProps {
  scoresByMetric: Record<string, Array<PrefectureScoreAverage>>;
  selectedPrefecture: string;
  onSelectPrefecture: (slug: string) => void;
}

interface HoveredPrefecture {
  left: number;
  top: number;
  slug: string;
  name: string;
  stats: PrefectureScoreAverage | null;
}

const PREF_NAME_BY_SLUG = new Map(PREFECTURES.map((p) => [p.slug, p.name]));

// Sequential green -> yellow -> red ramp (low -> high Black Score)
const COLOR_STOPS = [
  { t: 0.0, r: 34, g: 197, b: 94 }, // #22c55e
  { t: 0.25, r: 132, g: 204, b: 22 }, // #84cc16
  { t: 0.5, r: 234, g: 179, b: 8 }, // #eab308
  { t: 0.75, r: 249, g: 115, b: 22 }, // #f97316
  { t: 1.0, r: 220, g: 38, b: 38 }, // #dc2626
] as const;

function interpolateColor(ratio: number): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
    const a = COLOR_STOPS[i];
    const b = COLOR_STOPS[i + 1];
    if (a && b && clamped >= a.t && clamped <= b.t) {
      const local = (clamped - a.t) / (b.t - a.t);
      const r = Math.round(a.r + (b.r - a.r) * local);
      const g = Math.round(a.g + (b.g - a.g) * local);
      const bl = Math.round(a.b + (b.b - a.b) * local);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  const last = COLOR_STOPS.at(-1);
  if (!last) {
    return "rgb(220, 38, 38)";
  }
  return `rgb(${last.r}, ${last.g}, ${last.b})`;
}

export function JapanBlackScoreMap({
  scoresByMetric,
  selectedPrefecture,
  onSelectPrefecture,
}: JapanBlackScoreMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [activeMetric, setActiveMetric] = useState<string>("black_score");
  const [hovered, setHovered] = useState<HoveredPrefecture | null>(null);

  const activeOption = METRIC_OPTIONS.find((m) => m.key === activeMetric) ?? METRIC_OPTIONS[0];
  const data = useMemo(() => scoresByMetric[activeMetric] ?? [], [scoresByMetric, activeMetric]);

  const bySlug = useMemo(() => new Map(data.map((d) => [d.slug, d])), [data]);

  const { minAvg, maxAvg, nationalAvg, totalSchools } = useMemo(() => {
    if (data.length === 0) {
      return { minAvg: 0, maxAvg: 100, nationalAvg: 0, totalSchools: 0 };
    }
    let min = Infinity;
    let max = -Infinity;
    let weightedSum = 0;
    let countSum = 0;
    for (const item of data) {
      if (item.average < min) {
        min = item.average;
      }
      if (item.average > max) {
        max = item.average;
      }
      weightedSum += item.average * item.count;
      countSum += item.count;
    }
    return {
      minAvg: min,
      maxAvg: max,
      nationalAvg: countSum > 0 ? weightedSum / countSum : 0,
      totalSchools: countSum,
    };
  }, [data]);

  const topHighest = useMemo(() => data.slice(0, 5), [data]);
  const bottomLowest = useMemo(() => (data.length > 10 ? data.slice(-5) : data.slice(5)), [data]);
  const bottomStartRank = data.length > 10 ? data.length - 4 : 6;

  const span = maxAvg - minAvg;

  function getFill(slug: string): string {
    const entry = bySlug.get(slug);
    if (!entry) {
      return "var(--map-empty-fill)";
    }
    const ratio = span > 0 ? (entry.average - minAvg) / span : 0.5;
    return interpolateColor(ratio);
  }

  function handlePointerMove(e: React.PointerEvent<SVGPathElement>, slug: string) {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    const stats = bySlug.get(slug) ?? null;
    const name = stats?.name ?? PREF_NAME_BY_SLUG.get(slug) ?? slug;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setHovered({
      left: Math.min(x + 14, Math.max(8, rect.width - 180)),
      top: Math.max(8, y - 12),
      slug,
      name,
      stats,
    });
  }

  function handlePrefClick(slug: string) {
    if (selectedPrefecture === slug) {
      onSelectPrefecture("all");
    } else {
      onSelectPrefecture(slug);
    }
  }

  return (
    <section className="japan-map-section" aria-label="都道府県別スコア平均マップ">
      <div className="japan-map-card">
        <div className="japan-map-head">
          <div>
            <h2 className="japan-map-title">
              <span
                className="score-chart-swatch"
                style={{ backgroundColor: activeOption?.swatchColor ?? "#7c3aed" }}
                aria-hidden="true"
              />
              都道府県別 {activeOption?.label ?? "Black Score"} 平均
            </h2>
          </div>
          <div className="japan-map-controls">
            <div className="japan-map-tabs" role="tablist" aria-label="表示する指数">
              {METRIC_OPTIONS.map((opt) => {
                const active = opt.key === activeMetric;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className="japan-map-tab"
                    data-active={active}
                    onClick={() => {
                      setActiveMetric(opt.key);
                      setHovered(null);
                    }}
                  >
                    <span
                      className="japan-map-tab-dot"
                      style={{ backgroundColor: opt.swatchColor }}
                      aria-hidden="true"
                    />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="japan-map-body">
          <div className="japan-map-canvas" ref={wrapRef} onPointerLeave={() => setHovered(null)}>
            <svg
              viewBox={japanMap.viewBox}
              className="japan-map-svg"
              role="img"
              aria-label="日本の都道府県別 Black Score 平均地図"
            >
              {japanMap.locations.map((loc) => {
                const isSelected = selectedPrefecture === loc.id;
                const isHovered = hovered?.slug === loc.id;
                const stats = bySlug.get(loc.id);
                const jpName = stats?.name ?? PREF_NAME_BY_SLUG.get(loc.id) ?? loc.name;
                return (
                  <path
                    key={loc.id}
                    d={loc.path}
                    className="japan-map-pref"
                    data-selected={isSelected}
                    data-hovered={isHovered}
                    data-empty={!stats}
                    style={{ fill: getFill(loc.id) }}
                    role="button"
                    tabIndex={0}
                    aria-label={
                      stats
                        ? `${jpName}: 平均 ${stats.average.toFixed(1)} (${stats.count}校)`
                        : `${jpName}: データなし`
                    }
                    aria-pressed={isSelected}
                    onPointerMove={(e) => handlePointerMove(e, loc.id)}
                    onPointerEnter={(e) => handlePointerMove(e, loc.id)}
                    onClick={() => handlePrefClick(loc.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handlePrefClick(loc.id);
                      }
                    }}
                  />
                );
              })}
            </svg>

            <div className="japan-map-legend" aria-label="カラースケール">
              <span className="japan-map-legend-val">{minAvg.toFixed(1)}</span>
              <div className="japan-map-legend-bar" />
              <span className="japan-map-legend-val">{maxAvg.toFixed(1)}</span>
              <span className="japan-map-legend-sep" aria-hidden="true" />
              <span className="japan-map-legend-empty">
                <span className="japan-map-legend-swatch" />
                データなし
              </span>
            </div>

            {hovered && (
              <div
                className="japan-map-tooltip"
                style={{
                  left: hovered.left,
                  top: hovered.top,
                }}
                role="status"
              >
                <div className="japan-map-tooltip-name">{hovered.name}</div>
                {hovered.stats ? (
                  <>
                    <div className="japan-map-tooltip-score">
                      平均 <strong>{hovered.stats.average.toFixed(1)}</strong>
                    </div>
                    <div className="japan-map-tooltip-meta">
                      {hovered.stats.count}校 · {hovered.stats.min.toFixed(0)}–
                      {hovered.stats.max.toFixed(0)}
                    </div>
                  </>
                ) : (
                  <div className="japan-map-tooltip-meta">データなし</div>
                )}
              </div>
            )}
          </div>

          <div className="japan-map-rankings">
            <div className="japan-map-rank-group">
              <ul className="japan-map-rank-list">
                {topHighest.map((item, idx) => {
                  const isSelected = selectedPrefecture === item.slug;
                  const pct = maxAvg > 0 ? (item.average / 100) * 100 : 0;
                  return (
                    <li key={item.slug}>
                      <button
                        type="button"
                        className="japan-map-rank-row"
                        data-selected={isSelected}
                        onClick={() => handlePrefClick(item.slug)}
                      >
                        <span className="japan-map-rank-num">{idx + 1}</span>
                        <span className="japan-map-rank-name">{item.name}</span>
                        <span className="japan-map-rank-bar-wrap" aria-hidden="true">
                          <span
                            className="japan-map-rank-bar"
                            style={{
                              width: `${Math.min(100, pct)}%`,
                              backgroundColor: getFill(item.slug),
                            }}
                          />
                        </span>
                        <span className="japan-map-rank-val">{item.average.toFixed(1)}</span>
                        <span className="japan-map-rank-count">{item.count}校</span>
                      </button>
                    </li>
                  );
                })}
                {data.length > 10 && (
                  <li
                    aria-hidden="true"
                    style={{
                      padding: "4px 10px",
                      color: "var(--text-muted)",
                      fontSize: 13,
                      letterSpacing: "0.2em",
                    }}
                  >
                    ...
                  </li>
                )}
                {bottomLowest.map((item, idx) => {
                  const isSelected = selectedPrefecture === item.slug;
                  const pct = maxAvg > 0 ? (item.average / 100) * 100 : 0;
                  return (
                    <li key={item.slug}>
                      <button
                        type="button"
                        className="japan-map-rank-row"
                        data-selected={isSelected}
                        onClick={() => handlePrefClick(item.slug)}
                      >
                        <span className="japan-map-rank-num">{bottomStartRank + idx}</span>
                        <span className="japan-map-rank-name">{item.name}</span>
                        <span className="japan-map-rank-bar-wrap" aria-hidden="true">
                          <span
                            className="japan-map-rank-bar"
                            style={{
                              width: `${Math.min(100, pct)}%`,
                              backgroundColor: getFill(item.slug),
                            }}
                          />
                        </span>
                        <span className="japan-map-rank-val">{item.average.toFixed(1)}</span>
                        <span className="japan-map-rank-count">{item.count}校</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
