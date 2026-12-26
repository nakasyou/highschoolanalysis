import type { InputSchoolRecord, SchoolChunk } from "./lrml-types";

const EDITORIAL_LEAD_RE =
  /(?:情報公開請求(?:で|により)開示された|交付された|情報提供された|提供された).*?(?:校則|規則|心得).*?掲載しています。?$/;
const NO_DOCUMENT_RE =
  /(?:開示された(?:当該高校の)?文書はありません|東日本大震災の影響により現在、休校|深く哀悼の意を表します)/;
const OFFICIAL_NOTICE_RE = /^この学校の校則は公式に公開されています。参照:?$/;
const TOC_HEADER_RE = /^このページの目次$/;
const CSS_SELECTOR_LINE_RE = /^[.#@][a-zA-Z0-9_.\s,:>+~-]+\{\s*$/;
const CSS_DECLARATION_LINE_RE = /^[a-z-]+\s*:\s*[^;\u3000-\u9FFF]+;?\s*$/;
const CSS_CLOSE_BRACE_RE = /^\}\s*$/;

/**
 * kousoku.org の導入注記・自動生成目次・混入CSS・非開示案内など「校則本体ではないメタ行」を判定する。
 * 原文の改変は行わず、チャンク分割と実質カバレッジ計算のみで使用する。
 */
export function isMetaBoilerplateLine(line: string, prevLine?: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) {
    return true;
  }
  if (EDITORIAL_LEAD_RE.test(trimmed)) {
    return true;
  }
  if (NO_DOCUMENT_RE.test(trimmed)) {
    return true;
  }
  if (OFFICIAL_NOTICE_RE.test(trimmed)) {
    return true;
  }
  if (TOC_HEADER_RE.test(trimmed)) {
    return true;
  }
  if (
    CSS_SELECTOR_LINE_RE.test(trimmed) ||
    CSS_DECLARATION_LINE_RE.test(trimmed) ||
    CSS_CLOSE_BRACE_RE.test(trimmed)
  ) {
    return true;
  }
  // 「このページの目次」直後の連結見出し行 (kousoku.org WordPress TOC ブロック)
  if (prevLine && TOC_HEADER_RE.test(prevLine.trim())) {
    return true;
  }
  // 「この学校の校則は公式に公開されています。参照:」直後のリンクラベル行
  if (prevLine && OFFICIAL_NOTICE_RE.test(prevLine.trim())) {
    return true;
  }
  return false;
}

/**
 * 学校の全文をセクション・段落境界を保ったまま指定文字数上限のチャンクに分割する。
 * 各チャンクの text は school.text の正確な部分文字列になるため、
 * チャンク内からの逐語引用はそのまま school.text にも完全一致する。
 */
export function buildSchoolChunks(
  school: InputSchoolRecord,
  maxChunkChars = 2000,
): Array<SchoolChunk> {
  const fullText = school.text;
  const paragraphs = fullText.split("\n\n");

  const sectionHeadingSet = new Set(
    (school.sections ?? []).map((s) => s.heading?.trim()).filter((h): h is string => Boolean(h)),
  );

  // 各段落の school.text 内オフセットを計算
  const paraSpans: Array<{
    text: string;
    start: number;
    end: number;
    isHeading: boolean;
    isBoilerplate: boolean;
  }> = [];

  let cursor = 0;
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i] ?? "";
    const start = cursor;
    const end = start + p.length;
    cursor = end + 2; // "\n\n"

    const lines = p.split("\n");
    const nonMetaLines = lines.filter((line, idx) => !isMetaBoilerplateLine(line, lines[idx - 1]));
    const isBoilerplate = nonMetaLines.length === 0;
    const isHeading = sectionHeadingSet.has(p.trim());

    paraSpans.push({
      text: p,
      start,
      end,
      isHeading,
      isBoilerplate,
    });
  }

  const substantiveSpans = paraSpans.filter((s) => !s.isBoilerplate);
  const hasNonHeadingContent = substantiveSpans.some((s) => !s.isHeading);
  if (substantiveSpans.length === 0 || !hasNonHeadingContent) {
    return [];
  }

  // セクション見出しを優先的な分割点にしつつ、maxChunkChars 以内でまとめる
  const chunks: Array<SchoolChunk> = [];
  let activeHeading: string | null = null;
  let currentSpans: typeof substantiveSpans = [];
  let currentHeadings: Array<string> = [];
  let currentLen = 0;

  function flush() {
    if (currentSpans.length === 0) {
      return;
    }
    const first = currentSpans[0];
    const last = currentSpans.at(-1);
    if (!first || !last) {
      return;
    }
    const text = fullText.slice(first.start, last.end);
    chunks.push({
      index: chunks.length,
      headings: [...new Set(currentHeadings)],
      text,
      charStart: first.start,
      charEnd: last.end,
    });
    currentSpans = [];
    currentHeadings = activeHeading ? [activeHeading] : [];
    currentLen = 0;
  }

  for (const span of substantiveSpans) {
    if (span.isHeading) {
      // 見出し直前で現チャンクが十分大きければ区切る
      if (currentLen >= maxChunkChars * 0.65 && currentSpans.length > 0) {
        flush();
      }
      activeHeading = span.text.trim();
      currentHeadings.push(activeHeading);
    }

    const addedLen = span.text.length + (currentSpans.length > 0 ? 2 : 0);
    if (currentSpans.length > 0 && currentLen + addedLen > maxChunkChars) {
      flush();
    }

    // 単一段落が maxChunkChars を大きく超える場合は行単位で分割する
    if (span.text.length > maxChunkChars * 1.4) {
      flush();
      const lines = span.text.split("\n");
      let lineCursor = span.start;
      let blockStart = span.start;
      let blockLen = 0;
      for (const line of lines) {
        const lineEnd = lineCursor + line.length;
        if (blockLen > 0 && blockLen + line.length + 1 > maxChunkChars) {
          chunks.push({
            index: chunks.length,
            headings: activeHeading ? [activeHeading] : [],
            text: fullText.slice(blockStart, lineCursor - 1),
            charStart: blockStart,
            charEnd: lineCursor - 1,
          });
          blockStart = lineCursor;
          blockLen = 0;
        }
        blockLen += line.length + (blockLen > 0 ? 1 : 0);
        lineCursor = lineEnd + 1;
      }
      if (blockStart < span.end) {
        chunks.push({
          index: chunks.length,
          headings: activeHeading ? [activeHeading] : [],
          text: fullText.slice(blockStart, span.end),
          charStart: blockStart,
          charEnd: span.end,
        });
      }
      continue;
    }

    currentSpans.push(span);
    currentLen += addedLen;
  }

  flush();
  return chunks;
}
