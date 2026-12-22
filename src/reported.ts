// 내가 지도에 알린 곳: 폐업을 알리러 지도를 연 가게를 휴대폰(localStorage)이 기억했다가,
// 다음 측정 뒤 첫 화면에서 "그 가게를 이번 주에도 AI가 불렀나"를 물어보는 곳.
// 휴대폰은 질문 주소와 가게 id만 보내고, 서버는 그 질문의 최신 GenRank 답에서 그 가게를 찾아 돌려준다.
import { modelLabel } from "./config.js";
import { namedThisWeek } from "./factcheck.js";
import type { Results } from "./genrank.js";

export type ReportKey = { slug: string; id: string };
export type ReportStatus = { slug: string; id: string; week: string; named: boolean; models: string[]; rank: number | null };

const SLUG = /^[a-z0-9-]+--[a-z0-9-]+$/;
const ID = /^[0-9a-f-]{36}$/;

/** "places-cafes--daejeon|<가게 id>,…" → 맞는 것만, 같은 것은 한 번, 10개까지 */
export function parseReported(k: string | null): ReportKey[] {
  const out: ReportKey[] = [];
  for (const part of (k ?? "").split(",")) {
    const [slug, id] = part.split("|");
    if (!slug || !id || !SLUG.test(slug) || !ID.test(id)) continue;
    if (out.some((x) => x.slug === slug && x.id === id)) continue;
    out.push({ slug, id });
    if (out.length >= 10) break;
  }
  return out;
}

/** 이 질문의 최신 측정 답에 그 가게가 나왔는지, 나왔으면 어느 AI가 몇 번째로 */
export function reportStatus(key: ReportKey, latest: Results): ReportStatus {
  const hit = namedThisWeek(latest).find((x) => x.id === key.id);
  return {
    slug: key.slug, id: key.id, week: latest.week_start, named: !!hit,
    models: hit ? hit.models.map((m) => modelLabel(m.id)) : [],
    rank: hit ? Math.min(...hit.models.map((m) => m.rank || 99)) : null,
  };
}
