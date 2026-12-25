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
          <span>highschoolanalysis</span>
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
          </div>
        </div>
      </footer>
    </div>
  );
}
