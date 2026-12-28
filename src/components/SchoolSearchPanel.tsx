import { Search, X } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { prepareSchoolQuery, scoreSchoolFields } from "../lib/school-search";

export interface SchoolSearchOption {
  schoolCode: string;
  name: string;
  prefectureName: string;
}

export interface SchoolSearchPanelProps {
  /** Whether the search panel is currently open/active (controls fetching) */
  open: boolean;
  /** Visual variant matching existing dialog/popover styles */
  variant: "dialog" | "popover";
  /** Called when a school item is selected via click or Enter */
  onSelect: (school: SchoolSearchOption) => void;
  /** Optional fallback when submitting the search form with no highlighted item */
  onSubmitQuery?: (query: string) => void;
  /** Optional initial list shown while query is empty or before remote results arrive */
  initialSchools?: ReadonlyArray<SchoolSearchOption>;
  /** Optional school codes to exclude from results */
  excludeCodes?: ReadonlyArray<string>;
  /** Restrict search to schools with analyzed rule data */
  analyzedOnly?: boolean;
  /** Maximum number of results to request */
  limit?: number;
  /** Input placeholder text */
  placeholder?: string;
  /** Input aria-label */
  inputAriaLabel?: string;
  /** Listbox aria-label */
  listAriaLabel?: string;
  /** Optional ref for focusing the input externally */
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Auto-focus the input on mount */
  autoFocus?: boolean;
  /** Re-focus the input after selecting an item for continuous selection */
  keepFocusOnSelect?: boolean;
  /** Optional trailing element inside the search bar (e.g. dialog close button) */
  trailingSlot?: ReactNode;
}

export function SchoolSearchPanel({
  open,
  variant,
  onSelect,
  onSubmitQuery,
  initialSchools,
  excludeCodes,
  analyzedOnly = false,
  limit = 10,
  placeholder = "学校名・都道府県・コードで検索...",
  inputAriaLabel = "学校を検索",
  listAriaLabel = "検索結果",
  inputRef: externalInputRef,
  autoFocus = false,
  keepFocusOnSelect = false,
  trailingSlot,
}: SchoolSearchPanelProps) {
  const internalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = externalInputRef ?? internalInputRef;

  const [query, setQuery] = useState("");
  const [remoteState, setRemoteState] = useState<{
    query: string;
    schools: Array<SchoolSearchOption>;
  } | null>(null);
  const [loadingQuery, setLoadingQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const excludeSet = useMemo(() => new Set(excludeCodes ?? []), [excludeCodes]);
  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
      return;
    }

    // If initialSchools are provided and query is empty, skip redundant empty fetch
    if (!trimmedQuery && initialSchools && initialSchools.length > 0) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        setLoadingQuery(trimmedQuery);
        try {
          const params = new URLSearchParams({ limit: String(limit) });
          if (trimmedQuery) {
            params.set("q", trimmedQuery);
          }
          if (analyzedOnly) {
            params.set("analyzed_only", "true");
          }
          const res = await fetch(`/api/schools/search?${params.toString()}`, {
            signal: controller.signal,
          });
          if (!res.ok) {
            return;
          }
          const data = (await res.json()) as { schools?: Array<SchoolSearchOption> };
          setRemoteState({ query: trimmedQuery, schools: data.schools ?? [] });
        } catch {
          // ignore abort/network errors
        } finally {
          setLoadingQuery((prev) => (prev === trimmedQuery ? null : prev));
        }
      })();
    }, 100);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, trimmedQuery, limit, analyzedOnly, initialSchools]);

  const options = useMemo(() => {
    if (remoteState && remoteState.query === trimmedQuery) {
      return remoteState.schools.filter((s) => !excludeSet.has(s.schoolCode));
    }
    if (!initialSchools) {
      return [];
    }
    const available = initialSchools.filter((s) => !excludeSet.has(s.schoolCode));
    if (!trimmedQuery) {
      return available;
    }
    const prepared = prepareSchoolQuery(trimmedQuery);
    if (!prepared) {
      return available;
    }
    return available
      .map((s) => ({ school: s, score: scoreSchoolFields(s, prepared) }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => a.score - b.score || a.school.name.localeCompare(b.school.name, "ja"))
      .map((entry) => entry.school);
  }, [initialSchools, remoteState, excludeSet, trimmedQuery]);

  const safeActiveIndex = options.length > 0 ? Math.min(activeIndex, options.length - 1) : 0;
  const loading = loadingQuery === trimmedQuery;

  function handleSelect(school: SchoolSearchOption) {
    onSelect(school);
    setQuery("");
    setActiveIndex(0);
    if (keepFocusOnSelect) {
      window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev + 1) % options.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (options.length > 0) {
        setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = options[safeActiveIndex];
      if (target) {
        handleSelect(target);
      } else if (onSubmitQuery) {
        onSubmitQuery(trimmedQuery);
      }
    }
  }

  const isDialog = variant === "dialog";
  const formClass = isDialog ? "search-dialog-form" : "compare-picker-search";
  const iconClass = isDialog ? "search-dialog-icon" : "compare-picker-search-icon";
  const inputClass = isDialog ? "search-dialog-input" : "compare-picker-input";
  const listClass = isDialog ? "search-dialog-list" : "compare-picker-list";
  const emptyClass = isDialog ? "search-dialog-empty" : "compare-picker-empty";
  const itemClass = isDialog ? "search-dialog-item" : "compare-picker-item";
  const itemNameClass = isDialog ? "search-dialog-item-name" : "compare-picker-item-name";
  const itemMetaClass = isDialog ? "search-dialog-item-meta" : "compare-picker-item-meta";

  return (
    <>
      <div className={formClass}>
        <Search
          size={isDialog ? 16 : 14}
          strokeWidth={1.9}
          className={iconClass}
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="text"
          className={inputClass}
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          aria-label={inputAriaLabel}
          autoFocus={autoFocus}
        />
        {query && (
          <button
            type="button"
            className="compare-picker-clear"
            onClick={() => {
              setQuery("");
              setActiveIndex(0);
              inputRef.current?.focus();
            }}
            aria-label="検索をクリア"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        {trailingSlot}
      </div>

      <div className={listClass} role="listbox" aria-label={listAriaLabel}>
        {loading && options.length === 0 ? (
          <div className={emptyClass}>検索中...</div>
        ) : options.length === 0 ? (
          <div className={emptyClass}>該当する学校が見つかりません</div>
        ) : (
          options.map((school, index) => (
            <button
              key={school.schoolCode}
              type="button"
              role="option"
              aria-selected={index === safeActiveIndex}
              data-highlighted={index === safeActiveIndex ? "" : undefined}
              className={itemClass}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => handleSelect(school)}
            >
              <span className={itemNameClass}>{school.name}</span>
              <span className={itemMetaClass}>{school.prefectureName}</span>
            </button>
          ))
        )}
      </div>
    </>
  );
}
