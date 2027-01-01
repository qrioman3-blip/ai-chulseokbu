// HTML 조각. 서버에서 다 그려서 보내므로 자바스크립트가 꺼져 있어도 숫자와 출처가 보인다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { GENRANK_SITE, SITE } from "./config.js";

/**
 * 스타일은 HTML 안에 바로 넣는다: 첫 화면이 파일 하나로 그려지고(휴대폰에서 요청 한 번 덜),
 * HTML만 읽는 도구도 화면 크기별 배치(@media)와 색을 볼 수 있게. 파일을 못 읽으면 <link>로.
 */
let css: string | null | undefined;
function inlineCss(): string | null {
  if (css === undefined) {
    try { css = readFileSync(path.join(process.cwd(), "public/style.css"), "utf8"); } catch { css = null; }
  }
  return css;
}

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const DOW = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-13" → "12/13" */
export function md(ymd?: string | null): string {
  if (!ymd) return "";
  const [, m, d] = ymd.slice(0, 10).split("-").map(Number);
  return `${m}/${d}`;
}

/** "2026-12-13" → "12월 13일(일)" */
export function mdKo(ymd?: string | null): string {
  if (!ymd) return "";
  const dt = new Date(ymd.slice(0, 10) + "T00:00:00Z");
  return `${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일(${DOW[dt.getUTCDay()]})`;
}

export function addDays(ymd: string, n: number): string {
  const dt = new Date(ymd.slice(0, 10) + "T00:00:00Z");
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** 문자열로 정해지는 기울기 (도장이 같은 각도로만 찍히지 않게, 새로고침해도 같게) */
export function tilt(seed: string): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (Math.abs(h) % 17) - 8;
}

export type TagKind = "raw" | "calc" | "rule" | "grp" | "pub";
const TAG_TEXT: Record<TagKind, string> = {
  raw: "GenRank 숫자", calc: "출석부 계산", rule: "출석부 해석", grp: "출석부 묶음", pub: "공공데이터",
};
/** 출처 표시. title에 어느 API 어느 칸에서 왔는지 적는다. */
export function tag(kind: TagKind, source: string): string {
  return `<span class="tag ${kind}" title="${esc(source)}" tabindex="0">${TAG_TEXT[kind]}</span>`;
}

export function stamp(rank: number, seed: string): string {
  const f = rank <= 3 ? " f" : "";
  return `<div class="st${f}" style="--r:${tilt(seed)}deg" aria-label="${rank}번째">${rank}</div>`;
}

export function dot(label = "이름 안 나옴") {
  return `<div class="dot" role="img" aria-label="${label}"></div>`;
}

/** GenRank.com에서 같은 데이터를 볼 수 있는 페이지 주소 */
export const grUrl = {
  home: () => `${GENRANK_SITE}/ko-kr`,
  question: (slug: string) => `${GENRANK_SITE}/ko-kr/q/${encodeURIComponent(slug)}`,
  entity: (slug: string) => `${GENRANK_SITE}/ko-kr/e/${encodeURIComponent(slug)}`,
  category: (key: string, region?: string) => `${GENRANK_SITE}/ko-kr/c/${encodeURIComponent(key)}${region ? `/r/${encodeURIComponent(region)}` : ""}`,
};

/** GenRank.com으로 가는 링크. slug가 없으면 글자만 둔다. */
export function grA(href: string | undefined, text: string, cls = "gr"): string {
  if (!href) return text;
  return `<a class="${cls}" href="${esc(href)}" rel="noopener" target="_blank">${text}</a>`;
}

export type Source = { href: string; label: string };

export type Page = { title: string; description: string; week?: string | null; body: string; canonical?: string; ogImage?: string; noindex?: boolean;
  /** 뒤에서 찾는 중인 화면: 몇 초 뒤 저절로 다시 연다 (스크립트 없이) */
  refresh?: number;
  /** 이 화면 숫자가 나온 GenRank.com 페이지 (질문, 가게, 업종) */
  sources?: Source[] };

export function layout(p: Page): string {
  const weekLine = p.week ? `${mdKo(p.week)} 측정` : "매주 일요일 측정";
  const src = p.sources?.[0];
  const abs = (x: string) => (x.startsWith("/") ? SITE + x : x);
  const og = abs(p.ogImage ?? "/og/home.png");
  const srcLinks = (p.sources ?? []).map((s) => `<a href="${esc(s.href)}" rel="noopener" target="_blank">GenRank.com ${esc(s.label)}</a>`).join(", ");
  return `<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="AI 출석부"><meta property="og:locale" content="ko_KR">
<meta property="og:image" content="${esc(og)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(p.title)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(og)}">
${p.canonical ? `<link rel="canonical" href="${esc(abs(p.canonical))}"><meta property="og:url" content="${esc(abs(p.canonical))}">` : ""}${p.noindex ? `<meta name="robots" content="noindex">` : ""}${p.refresh ? `<meta http-equiv="refresh" content="${p.refresh}">` : ""}
<link rel="preload" href="/fonts/WantedSans-Bold.woff2" as="font" type="font/woff2" crossorigin>
${(() => { const c = inlineCss(); return c ? `<style>${c}</style>` : `<link rel="stylesheet" href="/style.css">`; })()}
<meta name="theme-color" content="#FBFBF9">
</head><body>
<header class="bar"><a class="mark" href="/"><span class="seal" aria-hidden="true">AI</span>AI 출석부</a>
<div class="src">출처: <a href="${esc(src?.href ?? grUrl.home())}" rel="noopener" target="_blank"${src ? ` title="GenRank.com ${esc(src.label)}"` : ""}>GenRank.com</a><br>${esc(weekLine)}</div></header>
<main>${p.body}</main>
<footer>
${srcLinks ? `<p>이 화면 숫자는 ${srcLinks}에서도 볼 수 있어요.</p>` : ""}
<p>AI 답 속 가게 이름, 순서, 링크는 모두 <a href="${grUrl.home()}" rel="noopener">GenRank.com</a> API v2에서 가져와요. 출처: GenRank.com. 숫자 옆 표시를 누르거나 길게 누르면 어느 API 어느 칸인지 보여요.</p>
<p>가게 주소와 영업 상태는 행정안전부 지방행정 인허가 조회서비스(공공데이터포털)에서 가져와요. 할 일은 출석부가 정한 해석이고, AI 답이 바뀐다는 약속은 아니에요.</p>
<p><a href="https://github.com/qrioman3-blip/ai-chulseokbu" rel="noopener">소스 코드</a></p>
</footer>
<script src="/app.js" defer></script>
</body></html>`;
}

/** 받침에 맞는 '와/과' (한글로 끝나지 않으면 '와') */
/** 받침에 따라 "이/가"를 붙인다. 영어 이름(Claude, ChatGPT)은 "가" */
export function ga(word: string): string {
  const c = word.trim().slice(-1).charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return word + ((c - 0xac00) % 28 ? "이" : "가");
  return word + "가";
}

export function wa(word: string): string {
  const c = word.trim().slice(-1).charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? "과" : "와";
  return "와";
}
