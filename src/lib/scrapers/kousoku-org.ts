/**
 * 全国校則一覧 (https://www.kousoku.org/) クライアント。
 * nakasyou/hsfind の packages/kousoku-org をベースに、
 * workerd / Node 双方で動作する形で取り込んだもの。
 */
import { parse } from "node-html-parser";
import type { HTMLElement } from "node-html-parser";

export const KOUSOKU_BASE_URL = "https://www.kousoku.org";

export interface KousokuSchoolEntry {
  /** 都道府県スラッグ (例: saitama) */
  prefecture: string;
  /** 学校コード (例: D111210000469) */
  code: string;
  url: string;
  lastModified: string | null;
}

export type KousokuBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; items: Array<string> }
  | { type: "table"; rows: Array<Array<string>> };

export interface KousokuSection {
  heading: string | null;
  level: number | null;
  blocks: Array<KousokuBlock>;
}

export interface KousokuSchoolRules {
  code: string;
  prefecture: string;
  prefectureName: string | null;
  schoolName: string;
  title: string;
  url: string;
  publishedAt: string | null;
  modifiedAt: string | null;
  lead: string | null;
  sections: Array<KousokuSection>;
  text: string;
}

export interface KousokuClientOptions {
  delayMs?: number;
  retries?: number;
  fetchImpl?: typeof fetch;
}

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml",
  "Accept-Language": "ja",
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function isBotCheck(html: string): boolean {
  return html.includes("<title>One moment, please...</title>");
}

export class KousokuOrgClient {
  private delayMs: number;
  private retries: number;
  private fetchImpl: typeof fetch;
  private lastRequestAt = 0;

  constructor(options: KousokuClientOptions = {}) {
    this.delayMs = options.delayMs ?? 500;
    this.retries = options.retries ?? 3;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private async fetchText(url: string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const wait = this.lastRequestAt + this.delayMs - Date.now();
      if (wait > 0) {
        await sleep(wait);
      }
      this.lastRequestAt = Date.now();
      const res = await this.fetchImpl(url, { headers: HEADERS });
      if (!res.ok) {
        throw new Error(`Failed to fetch ${url}: ${res.status}`);
      }
      const text = await res.text();
      if (!isBotCheck(text)) {
        return text;
      }
      if (attempt >= this.retries) {
        throw new Error(`Bot check did not clear for ${url}`);
      }
      await sleep(5000 * (attempt + 1));
    }
  }

  async listSchools(): Promise<Array<KousokuSchoolEntry>> {
    const index = await this.fetchText(`${KOUSOKU_BASE_URL}/wp-sitemap.xml`);
    const sitemaps: Array<string> = [];
    for (const match of index.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const loc = match[1] ?? "";
      if (loc.includes("wp-sitemap-posts-post")) {
        sitemaps.push(loc);
      }
    }
    const entries: Array<KousokuSchoolEntry> = [];
    for (const sitemap of sitemaps) {
      entries.push(...parseKousokuSitemap(await this.fetchText(sitemap)));
    }
    return entries;
  }

  async getSchool(prefectureOrUrl: string, code?: string): Promise<KousokuSchoolRules> {
    const url = code
      ? `${KOUSOKU_BASE_URL}/${prefectureOrUrl}/${code.toLowerCase()}/`
      : prefectureOrUrl;
    return parseKousokuSchoolPage(await this.fetchText(url), url);
  }
}

export function parseKousokuSitemap(xml: string): Array<KousokuSchoolEntry> {
  const entries: Array<KousokuSchoolEntry> = [];
  for (const m of xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)) {
    const url = m[1] ?? "";
    const path = url.match(/kousoku\.org\/([a-z]+)\/([a-z]\d+)\//);
    if (!path) {
      continue;
    }
    entries.push({
      prefecture: path[1] ?? "",
      code: (path[2] ?? "").toUpperCase(),
      url,
      lastModified: m[2] ?? null,
    });
  }
  return entries;
}

function cleanText(el: HTMLElement): string {
  return el.innerHTML
    .replaceAll(/<style[\s\S]*?<\/style>/gi, "")
    .replaceAll(/<script[\s\S]*?<\/script>/gi, "")
    .replaceAll(/<br\s*\/?>/gi, "\n")
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .split("\n")
    .map((line) => line.trim().replaceAll(/\s+/g, " "))
    .filter(Boolean)
    .join("\n");
}

function parseBlock(el: HTMLElement): KousokuBlock | null {
  const tag = el.tagName.toLowerCase();
  if (tag === "table") {
    const rows = el
      .querySelectorAll("tr")
      .map((tr) => tr.querySelectorAll("th, td").map((cell) => cleanText(cell)))
      .filter((row) => row.some(Boolean));
    return rows.length ? { type: "table", rows } : null;
  }
  if (tag === "ul" || tag === "ol") {
    const items = el
      .querySelectorAll(":scope > li")
      .map((li) => cleanText(li))
      .filter(Boolean);
    return items.length ? { type: "list", items } : null;
  }
  if (tag === "p" || tag === "div" || tag === "blockquote") {
    const text = cleanText(el);
    return text ? { type: "paragraph", text } : null;
  }
  return null;
}

function isHtmlElement(node: unknown): node is HTMLElement {
  return (
    typeof node === "object" &&
    node !== null &&
    "nodeType" in node &&
    node.nodeType === 1 &&
    "tagName" in node
  );
}

export function parseKousokuSchoolPage(html: string, url: string): KousokuSchoolRules {
  const root = parse(html);
  const title = root.querySelector(".entry-title")?.text.trim() ?? "";
  const titleMatch = title.match(/^【(.+?)】(.+?)の校則/);
  const path = url.match(/kousoku\.org\/([a-z]+)\/([a-z]\d+)\//);

  const meta = (property: string) =>
    root.querySelector(`meta[property="${property}"]`)?.getAttribute("content") ?? null;

  const content = root.querySelector(".entry-content");
  const sections: Array<KousokuSection> = [{ heading: null, level: null, blocks: [] }];
  for (const node of content?.childNodes ?? []) {
    if (!isHtmlElement(node)) {
      continue;
    }
    const heading = node.tagName.match(/^H([1-6])$/);
    if (heading) {
      sections.push({
        heading: cleanText(node),
        level: Number.parseInt(heading[1] ?? "2", 10),
        blocks: [],
      });
      continue;
    }
    const block = parseBlock(node);
    if (block) {
      sections.at(-1)?.blocks.push(block);
    }
  }

  const lead =
    sections[0]?.blocks
      .filter((b): b is { type: "paragraph"; text: string } => b.type === "paragraph")
      .map((b) => b.text)
      .join("\n") || null;

  const textParts: Array<string> = [];
  for (const section of sections) {
    if (section.heading) {
      textParts.push(section.heading);
    }
    for (const block of section.blocks) {
      if (block.type === "paragraph") {
        textParts.push(block.text);
      } else if (block.type === "list") {
        textParts.push(block.items.join("\n"));
      } else {
        textParts.push(block.rows.map((row) => row.join("\t")).join("\n"));
      }
    }
  }

  return {
    code: (path?.[2] ?? "").toUpperCase(),
    prefecture: path?.[1] ?? "",
    prefectureName: meta("article:section"),
    schoolName: titleMatch?.[2] ?? title,
    title,
    url,
    publishedAt: meta("article:published_time"),
    modifiedAt: meta("article:modified_time"),
    lead,
    sections: sections.filter((s) => s.heading !== null || s.blocks.length > 0),
    text: textParts.join("\n\n"),
  };
}
