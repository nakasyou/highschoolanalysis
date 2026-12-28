import { Link } from "@void/react";
import { Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { routeUrl } from "void/routes";
import type { ScoreRankingItem, ScoreRankingPage, ScoreSuggestionItem } from "../server/schools";

interface HoveredBar {
  x: number;
  y: number;
  prefectureName: string;
  name: string;
  score: string;
  color: string;
}

interface ScoreChartsProps {
  initialRankings: Record<string, ScoreRankingPage>;
}

interface ChartConfig {
  metric: string;
  title: string;
  subtitle: string;
  swatchColor: string;
}

const CHARTS: Array<ChartConfig> = [
  {
    metric: "black_score",
    title: "Black Score",
    subtitle: "4指標の平均スコア (0–100) · Higher is stricter",
    swatchColor: "#7c3aed",
  },
  {
    metric: "gender_gap_score",
    title: "Gender Gap",
    subtitle: "男女規定の非対称性スコア (0–100) · Higher is stricter",
    swatchColor: "#eab308",
  },
  {
    metric: "privacy_intervention_score",
    title: "Privacy Intervention",
    subtitle: "プライバシー介入スコア (0–100) · Higher is stricter",
    swatchColor: "#f97316",
  },
];

const PREFECTURE_COLORS: Record<string, string> = {
  北海道: "#2f304e",
  青森県: "#04773d",
  岩手県: "#145e70",
  宮城県: "#00594c",
  秋田県: "#990000",
  山形県: "#006bbd",
  福島県: "#d84b24",
  茨城県: "#434caf",
  栃木県: "#76b138",
  群馬県: "#4c0f7b",
  埼玉県: "#ed1c24",
  千葉県: "#1a15a3",
  東京都: "#199332",
  神奈川県: "#ff0000",
  新潟県: "#e20909",
  富山県: "#009f41",
  石川県: "#0088bb",
  福井県: "#00006b",
  山梨県: "#714d94",
  長野県: "#f66637",
  岐阜県: "#00693f",
  静岡県: "#004a8f",
  愛知県: "#a63c47",
  三重県: "#009900",
  滋賀県: "#3e88c0",
  京都府: "#942b9d",
  大阪府: "#33419a",
  兵庫県: "#6499cd",
  奈良県: "#5b1c1f",
  和歌山県: "#29437f",
  鳥取県: "#2e328c",
  島根県: "#950017",
  岡山県: "#650065",
  広島県: "#ab3748",
  山口県: "#693c34",
  徳島県: "#234794",
  香川県: "#005933",
  愛媛県: "#019066",
  高知県: "#7b171c",
  福岡県: "#0068b2",
  佐賀県: "#006462",
  長崎県: "#0a92d4",
  熊本県: "#931d23",
  大分県: "#be0428",
  宮崎県: "#159939",
  鹿児島県: "#20c0ff",
  沖縄県: "#c8003e",
};

const DEFAULT_BAR_COLOR = "#57534e";

function shortSchoolName(name: string): string {
  return name
    .replace(/高等学校$/, "高校")
    .replace(/^(北海道|東京都|大阪府|京都府|.{2,3}県)立/, "");
}

const PAGE_SIZE = 50;
const COL_WIDTH = 44;
const OVERSCAN = 8;

interface MetricFeedState {
  items: Array<ScoreRankingItem>;
  total: number;
  hasMore: boolean;
  loading: boolean;
}

function buildInitialFeeds(
  initialRankings: Record<string, ScoreRankingPage>,
): Record<string, MetricFeedState> {
  const result: Record<string, MetricFeedState> = {};
  for (const cfg of CHARTS) {
    const page = initialRankings[cfg.metric];
    if (page) {
      result[cfg.metric] = {
        items: page.items,
        total: page.total,
        hasMore: page.hasMore,
        loading: false,
      };
    }
  }
  return result;
}

interface FullScoreChartProps {
  cfg: ChartConfig;
  feed: MetricFeedState;
  onLoadMore: (metric: string, offset: number) => void;
  onEnsureIndex: (metric: string, targetIndex: number) => Promise<void>;
  onHover: (bar: HoveredBar | null) => void;
}

function FullScoreChart({
  cfg,
  feed,
  onLoadMore,
  onEnsureIndex,
  onHover,
}: FullScoreChartProps) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<Array<ScoreSuggestionItem>>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [highlightedCode, setHighlightedCode] = useState<string | null>(null);
  const [pendingJump, setPendingJump] = useState<{ schoolCode: string; rank: number } | null>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(1100);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!trimmedQuery) {
      searchSeqRef.current += 1;
      setSuggestions([]);
      setSuggestLoading(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSuggestLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/scores?metric=${encodeURIComponent(cfg.metric)}&mode=suggest&q=${encodeURIComponent(trimmedQuery)}&limit=8`,
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { items: Array<ScoreSuggestionItem> };
        if (searchSeqRef.current !== seq) return;
        setSuggestions(data.items);
      } catch {
        if (searchSeqRef.current !== seq) return;
        setSuggestions([]);
      } finally {
        if (searchSeqRef.current === seq) {
          setSuggestLoading(false);
        }
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [cfg.metric, trimmedQuery]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    setViewportWidth(el.clientWidth || 1100);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setViewportWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const totalWidth = feed.items.length * COL_WIDTH;
  const startIndex = Math.max(0, Math.floor(scrollLeft / COL_WIDTH) - OVERSCAN);
  const visibleCount = Math.ceil(viewportWidth / COL_WIDTH) + OVERSCAN * 2;
  const endIndex = Math.min(feed.items.length, startIndex + visibleCount);
  const visibleItems = feed.items.slice(startIndex, endIndex);

  const handleChartScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const nextLeft = el.scrollLeft;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setScrollLeft(nextLeft);
      });
    }
    if (
      feed.hasMore &&
      !feed.loading &&
      el.scrollWidth - (nextLeft + el.clientWidth) < 400
    ) {
      onLoadMore(cfg.metric, feed.items.length);
    }
  };

  useEffect(() => {
    if (!pendingJump) return;
    if (feed.items.length <= pendingJump.rank) return;
    const el = scrollRef.current;
    if (!el) return;

    const targetLeft = Math.max(
      0,
      36 + pendingJump.rank * COL_WIDTH - el.clientWidth / 2 + COL_WIDTH / 2,
    );
    setScrollLeft(targetLeft);
    el.scrollTo({ left: targetLeft, behavior: "smooth" });

    setHighlightedCode(pendingJump.schoolCode);
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedCode(null);
    }, 2600);
    setPendingJump(null);
  }, [pendingJump, feed.items.length]);

  const jumpToSchool = async (item: ScoreSuggestionItem) => {
    setSuggestOpen(false);
    setQuery(item.name);
    setPendingJump({ schoolCode: item.schoolCode, rank: item.rank });
    await onEnsureIndex(cfg.metric, item.rank);
  };

  return (
    <div id={`score-${cfg.metric}`} className="score-chart-expanded">
      <div className="score-chart-expanded-head">
        <div>
          <h3 className="score-chart-expanded-title">
            <span
              className="score-chart-swatch"
              style={{ backgroundColor: cfg.swatchColor }}
              aria-hidden="true"
            />
            {cfg.title}
          </h3>
          <p className="score-chart-sub">{cfg.subtitle}</p>
        </div>

        <div className="score-chart-search" ref={searchWrapRef}>
          <Search size={14} strokeWidth={1.8} className="score-chart-search-icon" aria-hidden="true" />
          <input
            type="search"
            className="score-chart-search-input"
            value={query}
            onFocus={() => setSuggestOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSuggestOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setSuggestOpen(false);
              } else if (e.key === "Enter" && suggestions.length > 0) {
                e.preventDefault();
                void jumpToSchool(suggestions[0]);
              }
            }}
            placeholder="学校を検索して移動"
            aria-label={`${cfg.title} の学校を検索`}
            aria-expanded={suggestOpen && trimmedQuery.length > 0}
          />
          {query && (
            <button
              type="button"
              className="score-chart-search-clear"
              onClick={() => {
                setQuery("");
                setSuggestions([]);
              }}
              aria-label="検索をクリア"
            >
              <X size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          )}

          {suggestOpen && trimmedQuery.length > 0 && (
            <div className="score-chart-suggestions" role="listbox">
              {suggestLoading ? (
                <div className="score-chart-suggestion-empty">検索中...</div>
              ) : suggestions.length === 0 ? (
                <div className="score-chart-suggestion-empty">
                  <div>該当する学校がありません</div>
                  <Link href="/submit" className="score-chart-suggestion-submit" prefetch>
                    この学校の校則を投稿する →
                  </Link>
                </div>
              ) : (
                suggestions.map((item) => {
                  const color = PREFECTURE_COLORS[item.prefectureName] ?? DEFAULT_BAR_COLOR;
                  const formatted = Number.isInteger(item.value)
                    ? String(item.value)
                    : item.value.toFixed(1);
                  return (
                    <button
                      key={item.schoolCode}
                      type="button"
                      className="score-chart-suggestion-item"
                      role="option"
                      onClick={() => void jumpToSchool(item)}
                    >
                      <span className="score-chart-suggestion-rank">#{item.rank + 1}</span>
                      <span
                        className="score-bar-tooltip-dot"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span className="score-chart-suggestion-name">{item.name}</span>
                      <span className="score-chart-suggestion-pref">{item.prefectureName}</span>
                      <span className="score-chart-suggestion-score">{formatted}</span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      <div className="score-chart-plot score-chart-plot-expanded">
        <div className="score-chart-gridlines score-chart-gridlines-expanded" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>

        <div
          className="score-expanded-scroll"
          ref={scrollRef}
          onScroll={handleChartScroll}
          onMouseLeave={() => onHover(null)}
        >
          <div className="score-expanded-spacer-x" style={{ width: totalWidth }}>
            <div
              className="score-expanded-bars-window"
              style={{ transform: `translate3d(${startIndex * COL_WIDTH}px, 0, 0)` }}
            >
              {visibleItems.map((item) => {
                const heightPct = Math.max(8, Math.min(100, item.value));
                const color = PREFECTURE_COLORS[item.prefectureName] ?? DEFAULT_BAR_COLOR;
                const href = routeUrl("/schools/[code]", {
                  params: { code: item.schoolCode },
                });
                const label = shortSchoolName(item.name);
                const formatted = Number.isInteger(item.value)
                  ? String(item.value)
                  : item.value.toFixed(1);

                return (
                  <Link
                    key={item.schoolCode}
                    href={href}
                    className="score-bar-col score-bar-col-expanded"
                    data-highlighted={highlightedCode === item.schoolCode ? "true" : undefined}
                    style={{ width: COL_WIDTH }}
                    aria-label={`${item.prefectureName} ${item.name} ${formatted}`}
                    onMouseEnter={(e) =>
                      onHover({
                        x: e.clientX,
                        y: e.clientY,
                        prefectureName: item.prefectureName,
                        name: item.name,
                        score: formatted,
                        color,
                      })
                    }
                    onMouseMove={(e) =>
                      onHover({
                        x: e.clientX,
                        y: e.clientY,
                        prefectureName: item.prefectureName,
                        name: item.name,
                        score: formatted,
                        color,
                      })
                    }
                  >
                    <div className="score-bar-track score-bar-track-expanded">
                      <div
                        className="score-bar-fill"
                        style={{ height: `${heightPct}%`, backgroundColor: color }}
                      >
                        <span className="score-bar-value">{formatted}</span>
                      </div>
                    </div>
                    <div className="score-bar-label-wrap">
                      <span className="score-bar-label">{label}</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ScoreCharts({ initialRankings }: ScoreChartsProps) {
  const [hovered, setHovered] = useState<HoveredBar | null>(null);
  const [feeds, setFeeds] = useState<Record<string, MetricFeedState>>(() =>
    buildInitialFeeds(initialRankings),
  );
  const loadingRef = useRef<Record<string, boolean>>({});

  const loadMore = useCallback(async (metric: string, currentOffset: number) => {
    if (loadingRef.current[metric]) {
      return;
    }
    loadingRef.current[metric] = true;
    setFeeds((prev) => {
      const existing = prev[metric] ?? {
        items: [],
        total: 0,
        hasMore: true,
        loading: false,
      };
      return {
        ...prev,
        [metric]: { ...existing, loading: true },
      };
    });

    try {
      const res = await fetch(
        `/api/scores?metric=${encodeURIComponent(metric)}&offset=${currentOffset}&limit=${PAGE_SIZE}`,
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as ScoreRankingPage;
      setFeeds((prev) => {
        const existing = prev[metric];
        const prevItems = currentOffset === 0 ? [] : (existing?.items ?? []);
        const seen = new Set(prevItems.map((i) => i.schoolCode));
        const merged = [...prevItems];
        for (const item of data.items) {
          if (!seen.has(item.schoolCode)) {
            seen.add(item.schoolCode);
            merged.push(item);
          }
        }
        return {
          ...prev,
          [metric]: {
            items: merged,
            total: data.total,
            hasMore: data.hasMore,
            loading: false,
          },
        };
      });
    } catch {
      setFeeds((prev) => {
        const existing = prev[metric];
        if (!existing) return prev;
        return {
          ...prev,
          [metric]: { ...existing, loading: false },
        };
      });
    } finally {
      loadingRef.current[metric] = false;
    }
  }, []);

  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;

  const ensureIndex = useCallback(async (metric: string, targetIndex: number) => {
    const needed = targetIndex + 25;
    let current = feedsRef.current[metric];
    if (!current || current.items.length >= needed || !current.hasMore) {
      return;
    }
    let offset = current.items.length;
    const collected: Array<ScoreRankingItem> = [];
    let total = current.total;
    let hasMore = current.hasMore;

    while (offset < needed && hasMore) {
      const batchSize = Math.min(200, Math.max(PAGE_SIZE, needed - offset));
      const res = await fetch(
        `/api/scores?metric=${encodeURIComponent(metric)}&offset=${offset}&limit=${batchSize}`,
      );
      if (!res.ok) break;
      const data = (await res.json()) as ScoreRankingPage;
      collected.push(...data.items);
      total = data.total;
      hasMore = data.hasMore;
      offset += data.items.length;
      if (data.items.length === 0) break;
    }

    if (collected.length > 0) {
      setFeeds((prev) => {
        const existing = prev[metric];
        const prevItems = existing?.items ?? [];
        const seen = new Set(prevItems.map((i) => i.schoolCode));
        const merged = [...prevItems];
        for (const item of collected) {
          if (!seen.has(item.schoolCode)) {
            seen.add(item.schoolCode);
            merged.push(item);
          }
        }
        return {
          ...prev,
          [metric]: {
            items: merged,
            total,
            hasMore,
            loading: false,
          },
        };
      });
    }
  }, []);

  const hasAnyScore = CHARTS.some((c) => (feeds[c.metric]?.total ?? 0) > 0);
  if (!hasAnyScore) {
    return null;
  }

  const scrollToMetric = (metric: string) => {
    const el = document.getElementById(`score-${metric}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className="score-charts-section" aria-label="校則スコアランキング">
      <div className="score-charts-grid">
        {CHARTS.map((cfg) => {
          const top = (feeds[cfg.metric]?.items ?? []).slice(0, 10);
          return (
            <div
              key={cfg.metric}
              className="score-chart-card"
              role="button"
              tabIndex={0}
              onClick={() => scrollToMetric(cfg.metric)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  scrollToMetric(cfg.metric);
                }
              }}
            >
              <div className="score-chart-head">
                <h2 className="score-chart-title">
                  <span
                    className="score-chart-swatch"
                    style={{ backgroundColor: cfg.swatchColor }}
                    aria-hidden="true"
                  />
                  {cfg.title}
                </h2>
                <p className="score-chart-sub">{cfg.subtitle}</p>
              </div>

              <div className="score-chart-plot">
                <div className="score-chart-gridlines" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>

                <div className="score-chart-bars" onMouseLeave={() => setHovered(null)}>
                  {top.map((item) => {
                    const heightPct = Math.max(8, Math.min(100, item.value));
                    const color = PREFECTURE_COLORS[item.prefectureName] ?? DEFAULT_BAR_COLOR;
                    const href = routeUrl("/schools/[code]", {
                      params: { code: item.schoolCode },
                    });
                    const label = shortSchoolName(item.name);
                    const formatted = Number.isInteger(item.value)
                      ? String(item.value)
                      : item.value.toFixed(1);

                    return (
                      <Link
                        key={item.schoolCode}
                        href={href}
                        className="score-bar-col"
                        aria-label={`${item.prefectureName} ${item.name} ${formatted}`}
                        onClick={(e) => e.stopPropagation()}
                        onMouseEnter={(e) =>
                          setHovered({
                            x: e.clientX,
                            y: e.clientY,
                            prefectureName: item.prefectureName,
                            name: item.name,
                            score: formatted,
                            color,
                          })
                        }
                        onMouseMove={(e) =>
                          setHovered({
                            x: e.clientX,
                            y: e.clientY,
                            prefectureName: item.prefectureName,
                            name: item.name,
                            score: formatted,
                            color,
                          })
                        }
                        prefetch
                      >
                        <div className="score-bar-track">
                          <div
                            className="score-bar-fill"
                            style={{ height: `${heightPct}%`, backgroundColor: color }}
                          >
                            <span className="score-bar-value">{formatted}</span>
                          </div>
                        </div>
                        <div className="score-bar-label-wrap">
                          <span className="score-bar-label">{label}</span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="score-full-charts">
        {CHARTS.map((cfg) => {
          const feed = feeds[cfg.metric];
          if (!feed || feed.total === 0) return null;
          return (
            <FullScoreChart
              key={cfg.metric}
              cfg={cfg}
              feed={feed}
              onLoadMore={(m, offset) => void loadMore(m, offset)}
              onEnsureIndex={ensureIndex}
              onHover={setHovered}
            />
          );
        })}
      </div>

      {hovered && (
        <div
          className="score-bar-tooltip"
          role="tooltip"
          style={{ left: hovered.x + 12, top: hovered.y - 12 }}
        >
          <div className="score-bar-tooltip-pref">
            <span
              className="score-bar-tooltip-dot"
              style={{ backgroundColor: hovered.color }}
              aria-hidden="true"
            />
            {hovered.prefectureName}
          </div>
          <div className="score-bar-tooltip-name">{hovered.name}</div>
          <div className="score-bar-tooltip-foot">
            <span className="score-bar-tooltip-score">{hovered.score}</span>
            <span className="score-bar-tooltip-hint">クリックで詳細 →</span>
          </div>
        </div>
      )}
    </section>
  );
}
