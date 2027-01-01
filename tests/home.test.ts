// 첫 화면: AI 추천 사실 확인이 맨 앞, 맞지 않는 곳은 폐업부터
import { describe, expect, it } from "vitest";
import { cardsBlock, homePage, problemsBlock, seatCard, type FactCard, type SeatHeadline } from "../src/views/home.js";
import type { FactCheck } from "../src/factcheck.js";
import { regions, weeks } from "./helpers.js";

const T = (o: Partial<FactCheck["totals"]>) => ({ open: 0, closed: 0, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0, ...o });
const jeju: FactCheck = {
  slug: "places-cafes--jeju", week: "2026-12-20", checkedAt: "2026-12-21T05:00:00Z", services: [], perModel: [],
  rows: [
    { id: "o", name: "새빌", models: [{ id: "openai/gpt-6-luna", rank: 5 }], status: "closed", record: { name: "새빌", address: "제주특별자치도 제주시", status: "폐업", licensedOn: "", closedOn: "" } },
    { id: "u", name: "울트라 마린", models: [{ id: "anthropic/claude-haiku-5.5", rank: 1 }], status: "closed", record: { name: "울트라마린", address: "제주특별자치도 제주시 애월읍", status: "폐업", licensedOn: "", closedOn: "20260604" } },
    { id: "e", name: "어딘가", models: [{ id: "openai/gpt-6-luna", rank: 1 }], status: "elsewhere", where: "서울특별시 마포구" },
    { id: "p", name: "윈드스톤", models: [{ id: "openai/gpt-6-luna", rank: 2 }], status: "open" },
  ],
  totals: T({ open: 1, closed: 2, elsewhere: 1 }),
};
const cards: FactCard[] = [
  { slug: "services-health-dental--gwangju", label: "광주 치과", place: "광주", week: "2026-12-20" },
  { slug: "places-cafes--jeju", label: "제주 카페 및 베이커리", place: "제주", week: "2026-12-20", fc: jeju },
];

describe("첫 화면 사실 확인", () => {
  it("맞지 않는 곳이 많은 질문 카드가 먼저, AI 답에서 앞 순서인 폐업 가게를 예로", () => {
    const h = cardsBlock(cards);
    expect(h.indexOf("제주 카페")).toBeLessThan(h.indexOf("광주 치과"));
    expect(h).toContain("4곳 중 2곳 폐업 기록만, 1곳 제주 인허가에 없는 이름");
    expect(h).toContain("Claude가 1번째로 댄 <b>울트라 마린</b>: 2026.06.04 폐업");
    expect(h).toContain("확인하는 중");
  });
  it("맞지 않는 곳 목록: 폐업 먼저, 폐업일이 없으면 '폐업'만, 지역 질문으로 링크", () => {
    const h = problemsBlock(cards);
    expect(h.indexOf("울트라 마린")).toBeLessThan(h.indexOf("새빌"));
    expect(h.indexOf("새빌")).toBeLessThan(h.indexOf("어딘가"));
    expect(h).toContain("제주특별자치도 제주시, 폐업");
    expect(h).toContain(`<a href="/q/places-cafes--jeju">`);
    expect(h).not.toContain("윈드스톤");
  });
  it("카드와 목록 옆에 GenRank.com 원래 페이지 링크(질문, 가게)", () => {
    const withGr = cards.map((c) => ({ ...c, gq: c.slug, ents: { u: "울트라-마린-jeju" } }));
    expect(cardsBlock(withGr)).toContain(`AI 답 원문은 GenRank.com 질문 페이지: <a class="gr" href="https://www.genrank.com/ko-kr/q/places-cafes--jeju"`);
    const p = problemsBlock(withGr);
    expect(p).toContain(`href="https://www.genrank.com/ko-kr/e/${encodeURIComponent("울트라-마린-jeju")}"`);
    expect(p).toContain(">GenRank.com 답</a>");
  });
  it("아직 아무 결과가 없으면 빈자리 대신 확인 중이라고 말함", () => {
    expect(problemsBlock([cards[0]])).toContain("맞춰 보는 중이에요");
  });
  it("첫 화면 HTML: 제목이 사실 확인, '지금은 / 출석부로는', 이름 없이 사실 확인이 첫 버튼", () => {
    const ctx = { regions: regions(), categoryNames: { "services-health-dental": "치과" }, receipts: [] } as any;
    const h = homePage(ctx, weeks()[0], undefined, cards);
    expect(h).toContain("문 닫은 가게,<br>AI는 아직 부르고 있을까?");
    expect(h).toContain("<h3>지금은</h3>");
    expect(h).toContain("<h3>출석부로는</h3>");
    // 지역·업종만 고르고 바로 사실 확인 (가게 이름은 선택)
    expect(h).toContain(`<form class="find" id="f-find" action="/check"`);
    expect(h.indexOf(`<button class="btn" type="submit">이 동네 AI 추천 사실 확인`)).toBeLessThan(h.indexOf(`id="f-name"`));
    expect(h).not.toMatch(/id="f-name"[^>]*required/);
    expect(h).toContain(`formaction="/find">우리 가게 출석부 보기`);
    // 읽기보다 쓰기 먼저: 사실 확인 버튼과 예시 바로 보기가 결과 카드와 긴 설명보다 앞
    const btn = h.indexOf(`이 동네 AI 추천 사실 확인</button>`);
    expect(btn).toBeLessThan(h.indexOf(`class="fcards"`));
    expect(btn).toBeLessThan(h.indexOf("네이버 AI 브리핑, 네이버 AI탭"));
    expect(h).toMatch(/<div class="chips">바로 보기 <a href="\/q\/services-health-dental--gwangju">광주 치과<\/a>/);
    expect(h.indexOf(`id="qback"`)).toBeLessThan(btn);
    // 지도에 폐업을 알린 가게가 있으면 app.js가 채우는 자리 (처음엔 숨김)
    expect(h).toContain(`<section class="reps" id="reps" hidden>`);
    // 가게 이름 칸은 아래에 있어도 같은 폼(f-find)으로 지역·업종과 같이 간다
    expect(h).toMatch(/id="f-name" name="name" form="f-find"/);
    // 이름 대신 주소로도 같은 폼에서 (새로 연 가게 사장님)
    expect(h).toMatch(/id="f-addr" name="addr" form="f-find"/);
    expect(h).toContain('formaction="/place">이 자리 옛 가게 보기</button>');
    expect(h).toContain('href="/place?region=daejeon&amp;category=places-cafes&amp;addr=%EC%88%98%ED%96%A5%EA%B8%B8%2031"');
  });
  it("가게 이름 칸에서 Enter: /check에 이름이 오면 /find로 넘김", async () => {
    const { checkRoute } = await import("../src/routes.js");
    const r = await checkRoute(new Request("https://x.test/check?region=gwangju&category=services-health-dental&name=%EC%99%84%ED%94%8C%EB%9E%80%ED%8A%B8"));
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://x.test/find?region=gwangju&category=services-health-dental&name=%EC%99%84%ED%94%8C%EB%9E%80%ED%8A%B8");
  });
});

describe("주소 목록 (sitemap.xml)", () => {
  it("인허가 자료가 있는 지역·업종마다 사실 확인 주소, 예시 가게 주소", async () => {
    const { sitemapXml } = await import("../src/routes.js");
    const ctx = { regions: regions(), categoryNames: {}, receipts: [] } as any;
    const x = sitemapXml(ctx, "https://ai-chulseokbu.vercel.app");
    expect(x).toContain("<loc>https://ai-chulseokbu.vercel.app/</loc>");
    expect(x).toContain("<loc>https://ai-chulseokbu.vercel.app/q/services-health-dental--gwangju</loc>");
    expect(x).toContain("/s/services-health-dental--gwangju/a22c10b4-f137-4d56-bd83-051a5ff4d910</loc>");
    expect(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });
});

describe("첫 화면 같은 자리 카드", () => {
  const h: SeatHeadline = {
    week: "2026-12-27", checked: 474, closed: 18, taken: 8, href: "/ghosts/places-cafes",
    name: "풍뉴가", place: "대전", closedOn: "20240205", days: 1056, named: 8, measured: 8,
    now: "풍류 소제", nowOn: "2024-02-07", nowNamed: 1, nowMeasured: 8,
  };
  it("옛 이름과 지금 이름을 제목 한 줄로, 근거 숫자는 아래에", () => {
    const c = seatCard(h);
    expect(c).toContain("그 자리엔 지금 풍류 소제, AI는 아직 풍뉴가");
    expect(c).toContain("폐업 1,056일 뒤 최근 8주 중 <b>8주</b> AI 답에 나옴");
    expect(c).toContain("<b>풍류 소제</b>는 2024.02.07 허가, 영업 중, AI 답엔 1주");
    expect(c).toContain("12개 지역 474곳 중 18곳 폐업 기록만, 8곳은 그 자리에 다른 이름 가게");
    expect(c).toContain('href="/ghosts/places-cafes"');
    // 데이터 옆 GenRank.com 원래 페이지 (카드 전체가 링크가 아니라 안에 링크)
    const g = seatCard({ ...h, gq: "places-cafes--daejeon", gent: "pungnyuga-daejeon", rep: { slug: "places-cafes--daejeon", id: "e1", place: "대전광역시" } });
    // 첫 화면 카드에서 바로 지도에 폐업 알리기 (누르면 이 휴대폰이 기억했다가 다음 측정 뒤 첫 화면에서 다시 보여 줌)
    expect(g).toContain('data-rep="places-cafes--daejeon|e1"');
    expect(g).toContain(">네이버 지도에서 폐업 알리기</a>");
    expect(g.startsWith('<div class="fcard seat">')).toBe(true);
    expect(g).toContain('GenRank.com 원래 페이지: <a class="gr" href="https://www.genrank.com/ko-kr/q/places-cafes--daejeon"');
    expect(g).toContain('href="https://www.genrank.com/ko-kr/e/pungnyuga-daejeon" rel="noopener" target="_blank">풍뉴가</a>');
  });
  it("지금 이름을 한 번도 안 불렀으면 그렇게, 카드는 맨 앞", () => {
    expect(seatCard({ ...h, now: "롤롤", nowNamed: 0 })).toContain("<b>롤롤</b>은 2024.02.07 허가, 영업 중, AI 답엔 한 번도 안 나옴");
    const b = cardsBlock([], h);
    expect(b.indexOf("fcard seat")).toBeGreaterThan(-1);
    // 첫 화면에선 지역·업종 고르기보다 먼저
    const ctx = { regions: regions(), categoryNames: {}, receipts: [] } as any;
    const page = homePage(ctx, weeks()[0], undefined, [], h);
    expect(page.indexOf("fcard seat")).toBeLessThan(page.indexOf('id="f-find"'));
  });
});
