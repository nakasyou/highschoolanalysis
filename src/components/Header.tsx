import { Link, useNavigation } from "@void/react";
import { Columns3, List, Upload } from "lucide-react";
import { ThemeToggle } from "./ui/ThemeToggle";

export function Header() {
  const nav = useNavigation();

  return (
    <header className="site-header">
      <div className="nav-progress" data-loading={nav.state !== "idle"} aria-hidden="true" />
      <div className="site-header-inner">
        <div className="header-left">
          <Link href="/" className="brand-lockup" prefetch>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" rx="2.5" />
              <line x1="12" y1="4" x2="12" y2="20" />
              <line x1="6.5" y1="9" x2="9.5" y2="9" />
              <line x1="6.5" y1="13" x2="9.5" y2="13" />
              <line x1="14.5" y1="9" x2="17.5" y2="9" />
              <line x1="14.5" y1="13" x2="17.5" y2="13" />
            </svg>
            <span>校則比較</span>
          </Link>

          <nav className="site-nav" aria-label="メインナビゲーション">
            <Link href="/" className="nav-link" prefetch>
              <List size={15} strokeWidth={1.8} className="nav-link-icon" aria-hidden="true" />
              一覧
            </Link>
            <Link href="/compare" className="nav-link" prefetch>
              <Columns3 size={15} strokeWidth={1.8} className="nav-link-icon" aria-hidden="true" />
              比較
            </Link>
            <Link href="/submit" className="nav-link" prefetch>
              <Upload size={15} strokeWidth={1.8} className="nav-link-icon" aria-hidden="true" />
              投稿
            </Link>
          </nav>
        </div>

        <div className="header-right">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
