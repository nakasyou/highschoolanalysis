/**
 * みんなの高校情報 (https://www.minkou.jp/hischool/) クライアント。
 * nakasyou/hsfind の packages/minkou をベースに、
 * workerd / Node 双方で動作する形で取り込んだもの。
 */
import { parse } from "node-html-parser";
import type { HTMLElement } from "node-html-parser";

export type MinkouOwnerType = "national" | "public" | "private";
export type MinkouGenderType = "coeducational" | "male" | "female";
export type MinkouAuthorType = "student" | "graduate" | "parent" | "unknown";

export interface MinkouDeviation {
  min: number;
  max: number;
}

export interface MinkouReviewScores {
  rules: number | null;
  bullying: number | null;
  club: number | null;
  further: number | null;
  facility: number | null;
  uniform: number | null;
  event: number | null;
}

export interface MinkouSchoolInfo {
  id: number;
  name: string;
  kana: string;
  prefecture: string;
  municipality: string;
  ownerType: MinkouOwnerType;
  genderType: MinkouGenderType;
  deviation: MinkouDeviation | null;
  reviewScores: MinkouReviewScores;
  url: string;
}

export interface MinkouSchoolReview {
  schoolId: number;
  reviewId: number | null;
  title: string;
  score: number | null;
  scores: MinkouReviewScores;
  authorType: MinkouAuthorType;
  enrollmentYear: number | null;
  gender: "male" | "female" | null;
  postedAt: string | null;
  texts: Record<string, string>;
  truncated: boolean;
  fullTextLength: number | null;
}

export interface FetchMinkouReviewsOptions {
  sessionCookie?: string;
  cookieHeader?: string;
  maxPages?: number;
  delayMs?: number;
  fetchImpl?: typeof fetch;
}

const SCORE_LABELS: Array<[string, keyof MinkouReviewScores]> = [
  ["校則", "rules"],
  ["いじめの少なさ", "bullying"],
  ["部活", "club"],
  ["進学", "further"],
  ["施設", "facility"],
  ["制服", "uniform"],
  ["イベント", "event"],
];

function cleanInlineText(el: HTMLElement | null | undefined): string {
  return el?.text.trim().replaceAll(/\s+/g, " ") ?? "";
}

function parseScores(el: HTMLElement): MinkouReviewScores {
  const item = cleanInlineText(el.querySelector(".mod-reviewItem"));
  const scores: MinkouReviewScores = {
    rules: null,
    bullying: null,
    club: null,
    further: null,
    facility: null,
    uniform: null,
    event: null,
  };
  for (const [label, key] of SCORE_LABELS) {
    const m = item.match(new RegExp(`${label}\\s*([0-9]+|-)\\b`));
    scores[key] = m?.[1] && m[1] !== "-" ? Number.parseInt(m[1], 10) : null;
  }
  return scores;
}

function parseReview(schoolId: number, el: HTMLElement): MinkouSchoolReview | null {
  const titleEl = el.querySelector(".mod-reviewTitle");
  if (!titleEl) {
    return null;
  }

  const href = titleEl.querySelector("a")?.getAttribute("href") ?? "";
  const posterId = cleanInlineText(el.querySelector(".mod-reviewList-id")).match(/\d+/)?.[0];
  const reviewIdRaw = href.match(/rd_(\d+)/)?.[1] ?? posterId;
  const reviewId = reviewIdRaw ? Number.parseInt(reviewIdRaw, 10) : null;

  const dd = el.querySelector(".mod-reviewTop dd");
  const authorLine = dd?.childNodes
    .filter((n) => n.nodeType === 3)
    .map((n) => n.text.trim())
    .join(" ");
  const authorType: MinkouAuthorType = authorLine?.includes("在校生")
    ? "student"
    : authorLine?.includes("卒業生")
      ? "graduate"
      : authorLine?.includes("保護者")
        ? "parent"
        : "unknown";
  const enrollmentYearRaw = authorLine?.match(/(\d{4})年入学/)?.[1];

  const iconAlt = el.querySelector(".mod-reviewTop dt img")?.getAttribute("alt") ?? "";
  const gender = iconAlt.startsWith("男性") ? "male" : iconAlt.startsWith("女性") ? "female" : null;

  const dateMatch = cleanInlineText(el.querySelector(".mod-reviewDate")).match(
    /(\d{4})年(\d{1,2})月/,
  );
  const postedAt = dateMatch ? `${dateMatch[1]}-${dateMatch[2]?.padStart(2, "0")}` : null;

  const scoreRaw = cleanInlineText(el.querySelector(".mod-reviewScore-num"));
  const score = scoreRaw ? Number.parseFloat(scoreRaw) : null;

  const texts: Record<string, string> = {};
  for (const li of el.querySelectorAll(".mod-reviewList-list li")) {
    const category = cleanInlineText(li.querySelector(".mod-reviewTitle3"));
    const bodyEl = li.querySelector(".mod-reviewList-txt");
    if (!category || !bodyEl) {
      continue;
    }
    const clone = parse(bodyEl.outerHTML);
    clone.querySelector(".mod-reviewList-txt-moreLogin")?.remove();
    const body = clone
      .querySelector(".mod-reviewList-txt")
      ?.innerHTML.replaceAll(/<br\s*\/?>/gi, "\n")
      .replaceAll(/<[^>]+>/g, "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n");
    if (body) {
      texts[category] = body;
    }
  }

  const moreLogin = cleanInlineText(el.querySelector(".mod-reviewList-txt-moreLogin"));
  const fullTextLengthRaw = moreLogin.match(/全([\d,]+)文字/)?.[1];

  return {
    schoolId,
    reviewId,
    title: cleanInlineText(titleEl),
    score: score !== null && !Number.isNaN(score) ? score : null,
    scores: parseScores(el),
    authorType,
    enrollmentYear: enrollmentYearRaw ? Number.parseInt(enrollmentYearRaw, 10) : null,
    gender,
    postedAt,
    texts,
    truncated: Boolean(el.querySelector(".mod-reviewList-list-login")),
    fullTextLength: fullTextLengthRaw
      ? Number.parseInt(fullTextLengthRaw.replaceAll(",", ""), 10)
      : null,
  };
}

class CookieJar {
  private cookies = new Map<string, string>();

  constructor(cookieHeader: string | undefined) {
    for (const part of cookieHeader?.split(";") ?? []) {
      const eq = part.indexOf("=");
      if (eq > 0) {
        this.cookies.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
      }
    }
  }

  header(): string | undefined {
    if (this.cookies.size === 0) {
      return undefined;
    }
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  absorb(res: Response) {
    const setCookies =
      typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const setCookie of setCookies) {
      const pair = setCookie.split(";")[0] ?? "";
      const eq = pair.indexOf("=");
      if (eq > 0) {
        this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
  }
}

export async function getMinkouSchoolInfo(
  id: number,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<MinkouSchoolInfo> {
  const url = `https://www.minkou.jp/hischool/school/${id}/`;
  const [schoolHtml, reviewHtml] = await Promise.all([
    fetchImpl(url).then((r) => {
      if (!r.ok) {
        throw new Error(`Failed to fetch minkou school ${id}: ${r.status}`);
      }
      return r.text();
    }),
    fetchImpl(`https://www.minkou.jp/hischool/school/review/${id}/`).then((r) => {
      if (!r.ok) {
        throw new Error(`Failed to fetch minkou review summary ${id}: ${r.status}`);
      }
      return r.text();
    }),
  ]);

  const parsed = parse(schoolHtml);
  const name = parsed.querySelector(".mod-school-name")?.text.trim() ?? "";
  const kana =
    parsed.querySelector(".mod-school-caption")?.text.replaceAll(/[()]/g, "").trim() ?? "";

  const specItem = parsed.querySelector(".mod-school-spec");
  const prefecture =
    specItem?.querySelector('[data-category^="search_prefecture"]')?.text.trim() ?? "";
  const municipality =
    specItem?.querySelector('[data-category^="search_municipality"]')?.text.trim() ?? "";

  const ownerRaw = specItem?.querySelector('[data-category="search_kokkoshiritsu"]')?.text.trim();
  const ownerType: MinkouOwnerType =
    ownerRaw === "公立" ? "public" : ownerRaw === "国立" ? "national" : "private";

  const genderRaw = specItem?.querySelector('[data-category="search_kyogaku"]')?.text.trim();
  const genderType: MinkouGenderType =
    genderRaw === "共学" ? "coeducational" : genderRaw === "男子校" ? "male" : "female";

  const deviationText = parsed.querySelector(".mod-school-hensa span")?.text.trim();
  let deviation: MinkouDeviation | null = null;
  if (deviationText && deviationText !== "-") {
    if (deviationText.includes("-")) {
      const [minStr, maxStr] = deviationText.split("-").map((s) => s.trim());
      const min = Number.parseInt(minStr ?? "", 10);
      const max = Number.parseInt(maxStr ?? "", 10);
      if (!Number.isNaN(min) && !Number.isNaN(max)) {
        deviation = { min, max };
      }
    } else {
      const value = Number.parseInt(deviationText, 10);
      if (!Number.isNaN(value)) {
        deviation = { min: value, max: value };
      }
    }
  }

  const reviewDom = parse(reviewHtml);
  const scores = reviewDom.querySelectorAll(".mod-reviewTotalv2-score").map((el) => {
    const num = Number.parseFloat(el.text.trim());
    return Number.isNaN(num) ? null : num;
  });

  return {
    id,
    name,
    kana,
    prefecture,
    municipality,
    ownerType,
    genderType,
    deviation,
    reviewScores: {
      rules: scores[0] ?? null,
      bullying: scores[1] ?? null,
      club: scores[2] ?? null,
      further: scores[3] ?? null,
      facility: scores[4] ?? null,
      uniform: scores[5] ?? null,
      event: scores[6] ?? null,
    },
    url,
  };
}

export async function getMinkouSchoolReviews(
  schoolId: number,
  options: FetchMinkouReviewsOptions = {},
): Promise<Array<MinkouSchoolReview>> {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const cookieHeader =
    options.cookieHeader ??
    (options.sessionCookie ? `session=${options.sessionCookie}` : undefined);
  const jar = new CookieJar(cookieHeader);
  const maxPages = options.maxPages ?? 3;
  const delayMs = options.delayMs ?? 500;

  const all: Array<MinkouSchoolReview> = [];
  const seen = new Set<string>();

  for (let page = 1; page <= maxPages; page++) {
    const path =
      page <= 1
        ? `/hischool/school/review/${schoolId}/`
        : `/hischool/school/review/${schoolId}/page=${page}`;
    const cookie = jar.header();
    const res = await fetchImpl(`https://www.minkou.jp${path}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
        Referer: "https://www.minkou.jp/",
        Origin: "https://www.minkou.jp",
        ...(cookie ? { Cookie: cookie } : null),
      },
    });
    jar.absorb(res);
    if (!res.ok) {
      throw new Error(`Failed to fetch minkou reviews: ${res.status} ${path}`);
    }
    const root = parse(await res.text());
    const reviews = root
      .querySelectorAll(".mod-reviewList > ul > li")
      .map((el) => parseReview(schoolId, el))
      .filter((r): r is MinkouSchoolReview => r !== null);

    for (const review of reviews) {
      const key = review.reviewId
        ? `id:${review.reviewId}`
        : `${review.title}|${review.postedAt}|${review.enrollmentYear}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      all.push(review);
    }

    const hasNext = root
      .querySelectorAll('a[href*="page="]')
      .some((a) => a.getAttribute("href")?.includes(`page=${page + 1}`));
    if (!hasNext || reviews.length === 0) {
      break;
    }
    if (delayMs > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, delayMs);
      });
    }
  }

  return all;
}
