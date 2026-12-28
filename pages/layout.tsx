import { Link } from "@void/react";
import type { ReactNode } from "react";
import { Header } from "../src/components/Header";
import "../src/styles/global.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-frame">
      <Header />
      <main className="page-shell">{children}</main>
      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>
            High School Analysis — a parody of{" "}
            <a href="https://artificialanalysis.ai/" target="_blank" rel="noreferrer">
              Artificial Analysis
            </a>
          </span>
          <div className="site-footer-links">
            <a href="https://www.kousoku.org/" target="_blank" rel="noreferrer">
              kousoku.org
            </a>
            <a href="https://www.minkou.jp/hischool/" target="_blank" rel="noreferrer">
              minkou.jp
            </a>
            <a href="/api/schools" target="_blank" rel="noreferrer">
              API
            </a>
            <a
              href="https://github.com/nakasyou/highschoolanalysis"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>
            <Link href="/disclaimer" prefetch>
              免責事項
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
