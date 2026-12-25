import type { ReactNode } from "react";
import { Header } from "../src/components/Header";
import "../src/styles/global.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main className="page-shell">{children}</main>
      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>highschoolanalysis — 校則の構造化データのみを表示し、原文は引用元リンクで参照</span>
          <div className="site-footer-links">
            <a href="https://www.kousoku.org/" target="_blank" rel="noreferrer">
              全国校則一覧 (kousoku.org)
            </a>
            <a href="https://www.minkou.jp/hischool/" target="_blank" rel="noreferrer">
              みんなの高校情報 (minkou.jp)
            </a>
            <a href="/api/schools" target="_blank" rel="noreferrer">
              API
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
