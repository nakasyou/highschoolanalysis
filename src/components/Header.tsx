import { Link, useNavigation } from "@void/react";
import { Search } from "lucide-react";
import { useState } from "react";
import { SearchDialog } from "./SearchDialog";
import { ThemeToggle } from "./ui/ThemeToggle";

export function Header() {
  const nav = useNavigation();
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="nav-progress" data-loading={nav.state !== "idle"} aria-hidden="true" />
      <div className="site-header-inner">
        <div className="header-left">
          <Link href="/" className="brand-pill" prefetch>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="brand-pill-icon"
            >
              <rect x="3" y="4" width="7" height="4" rx="1" fill="currentColor" />
              <rect x="12" y="4" width="9" height="4" rx="1" fill="currentColor" opacity="0.7" />
              <rect x="3" y="10" width="11" height="4" rx="1" fill="currentColor" />
              <rect x="16" y="10" width="5" height="4" rx="1" fill="currentColor" opacity="0.7" />
              <rect x="3" y="16" width="8" height="4" rx="1" fill="currentColor" />
              <rect x="13" y="16" width="8" height="4" rx="1" fill="currentColor" opacity="0.7" />
            </svg>
            <span className="brand-pill-text">High School Analysis</span>
          </Link>
        </div>

        <nav className="nav-pill" aria-label="メインナビゲーション">
          <Link href="/" className="nav-pill-link" prefetch>
            学校一覧
          </Link>
          <Link href="/compare" className="nav-pill-link" prefetch>
            比較
          </Link>
        </nav>

        <div className="header-right">
          <button
            type="button"
            className="header-search-btn"
            onClick={() => setSearchOpen(true)}
            aria-label="学校を検索"
          >
            <Search size={15} strokeWidth={2} aria-hidden="true" />
            <span className="header-search-label">検索</span>
            <kbd className="header-search-kbd">⌘K</kbd>
          </button>

          <Link href="/submit" className="header-publish-btn" prefetch>
            校則を投稿
          </Link>

          <ThemeToggle />
        </div>
      </div>

      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
    </header>
  );
}
