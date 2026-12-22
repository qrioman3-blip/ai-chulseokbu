// 결과 다음 한 걸음: 화면에서 바로 이어 하는 일, 다음 주에 다시 볼 이유
import { describe, expect, it } from "vitest";
import { calRoute } from "../src/routes.js";
import { questionCalendar } from "../src/calendar.js";
import { namedThisWeek, type FactCheck } from "../src/factcheck.js";
import { factPage } from "../src/views/facts.js";
import { againLine, problemsBlock, type FactCard } from "../src/views/home.js";
import { mapActs, topSources, weekDiff } from "../src/views/next.js";
import { weeks } from "./helpers.js";

const SLUG = "services-health-dental--gwangju";
const fc = (): FactCheck => {
  const latest = weeks()[0];
  const named = namedThisWeek(latest);
  const rows = named.map((n, i) => ({ ...n, status: i === 0 ? "closed" as const : "open" as const,
    record: { name: n.name, address: "전남광주통합특별시 서구 치평로 30", status: i === 0 ? "폐업" : "영업중", licensedOn: "", closedOn: i === 0 ? "20260604" : "" } }));
  return { slug: SLUG, week: latest.week_start, checkedAt: "2026-12-21T03:30:00Z", rows, services: ["의원"], perModel: [],
    totals: { open: rows.length - 1, closed: 1, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0 } };
};

describe("지난주와 견주기", () => {
  it("새로 나온 곳은 이번 주에만, 빠진 곳은 지난주에만 있는 가게", () => {
    const [latest, prev] = weeks();
    const d = weekDiff(latest, prev)!;
    const now = new Set(namedThisWeek(latest).map((x) => x.id));
    const before = new Set(namedThisWeek(prev).map((x) => x.id));
    expect(d.from).toBe(prev.week_start);
    expect(d.added.length + d.dropped.length).toBeGreaterThan(0);
    for (const x of d.added) expect(now.has(x.id) && !before.has(x.id)).toBe(true);
    for (const x of d.dropped) expect(before.has(x.id) && !now.has(x.id)).toBe(true);
  });
  it("지난주 답이 없거나 같은 주면 견주지 않는다", () => {
    const [latest] = weeks();
    expect(weekDiff(latest)).toBeUndefined();
    expect(weekDiff(latest, latest)).toBeUndefined();
  });
});

describe("사장님이 먼저 할 일", () => {
  it("AI 답 링크를 출석부 출처 종류로 묶고, 할 일이 있는 종류만 AI 수 많은 순으로", () => {
    const xs = topSources(weeks()[0]);
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) expect(x.action).not.toBe("");
    for (let i = 1; i < xs.length; i++) expect(xs[i - 1].models.size).toBeGreaterThanOrEqual(xs[i].models.size);
    expect(xs.some((x) => x.kind === "genrank")).toBe(false);
  });
});

describe("지도에서 바로 열기", () => {
  it("폐업이면 지도 앱에서 폐업 알리기, 이름 없는 곳은 찾아보기, 영업 중이면 링크 없음", () => {
    const c = mapActs("울트라 마린", "제주", "closed");
    expect(c).toContain(`https://map.naver.com/p/search/${encodeURIComponent("울트라 마린 제주")}`);
    expect(c).toContain("폐업 알리기");
    expect(c).toContain("google.com/maps/search/?api=1&amp;query=");
    expect(mapActs("이한치과의원", "광주", "elsewhere")).toContain("찾아보기");
    expect(mapActs("윈드스톤", "제주", "open")).toBe("");
    expect(mapActs("<x>", "제주", "none")).not.toContain("<x>");
  });
  it("폐업 알리기 링크에는 이 휴대폰이 기억할 질문 주소와 가게 id를 단다 (찾아보기에는 안 단다)", () => {
    const rep = { slug: "places-cafes--jeju", id: "a22c10b4-f137-4d56-bd83-051a5ff4d910" };
    expect(mapActs("울트라 마린", "제주", "closed", rep)).toContain(`data-rep="places-cafes--jeju|a22c10b4-f137-4d56-bd83-051a5ff4d910" data-name="울트라 마린"`);
    expect(mapActs("이한치과의원", "광주", "elsewhere", rep)).not.toContain("data-rep");
    expect(mapActs("<x>", "제주", "closed", rep)).toContain(`data-name="&lt;x&gt;"`);
  });
});

describe("사실 확인 화면의 다음 한 걸음", () => {
  it("손님 할 일, 사장님 할 일과 가게 이름 칸, 지난주 비교, 캘린더, 보내기가 첫 HTML에 있다", () => {
    const [latest, prev] = weeks();
    const h = factPage({ slug: SLUG, place: "광주광역시", category: "치과", latest, prev, fc: fc(), findHref: "/" });
    expect(h).toContain("이 결과로 바로 할 일");
    expect(h).toContain("손님이면");
    expect(h).toContain("사장님이면");
    expect(h).toContain("폐업 알리기");
    expect(h).toMatch(/<form class="qfind" action="\/find" method="get"[^>]*><input type="hidden" name="region" value="gwangju"><input type="hidden" name="category" value="services-health-dental">/);
    expect(h).toContain(`지난주(${Number(prev.week_start.slice(5, 7))}/${Number(prev.week_start.slice(8))})와 견주면`);
    expect(h).toContain(`/cal.ics?path=${encodeURIComponent(`/q/${SLUG}`)}`);
    expect(h).toContain("data-share");
    expect(h).toContain(`id="qvisit" data-slug="${SLUG}"`);
  });
  it("지난주 답을 못 받으면 비교 줄만 빠진다", () => {
    const [latest] = weeks();
    const h = factPage({ slug: SLUG, place: "광주광역시", category: "치과", latest, fc: fc(), findHref: "/" });
    expect(h).not.toContain("와 견주면");
    expect(h).toContain("이 결과로 바로 할 일");
  });
});

describe("첫 화면에서 다시 올 이유", () => {
  const cards: FactCard[] = [{ slug: SLUG, label: "광주 치과", place: "광주", week: "2026-12-20", fc: fc() }];
  it("다음 측정 날짜, 질문별 캘린더 알림, 지난번 본 질문 자리", () => {
    const h = againLine(cards, "2026-12-20");
    expect(h).toContain("12월 27일");
    expect(h).toContain(`/cal.ics?path=${encodeURIComponent(`/q/${SLUG}`)}`);
  });
  it("맞지 않는 곳 목록에서 지도 앱으로 바로", () => {
    expect(problemsBlock(cards)).toContain("map.naver.com/p/search/");
  });
});

describe("사실 확인 화면 캘린더", () => {
  it("/q 주소면 질문 일정, 이상한 주소는 거절", async () => {
    const ics = questionCalendar("https://x.test", `/q/${SLUG}`, "광주 치과", Date.parse("2026-12-20T15:00:00Z"));
    expect(ics.replace(/\r\n /g, "")).toContain("SUMMARY:AI 출석부: 광주 치과 AI 추천 사실 확인");
    expect(ics).toContain("DTSTART:20261227T000000Z");
    const ok = calRoute(new Request(`https://x.test/cal.ics?path=/q/${SLUG}&name=x`));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain(`URL:https://x.test/q/${SLUG}`);
    expect(calRoute(new Request("https://x.test/cal.ics?path=/q/../x")).status).toBe(400);
  });
});
