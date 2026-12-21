// 화면 숫자 = API 응답. 기대값은 12/13 주 실제 응답에서 손으로 센 값(준비 문서 테스트_기대값).
import { describe, expect, it } from "vitest";
import { buildLedger, questionSpread, quoteFor } from "../src/ledger.js";
import { WAN, history, overview, weeks } from "./helpers.js";

const GPT = "openai/gpt-6-luna", CLAUDE = "anthropic/claude-haiku-5.5", GEMINI = "google/gemini-3.5-flash-lite";
const GAIO = "serpapi/google-ai-overview", TAB = "serpapi/naver-ai-mode", BRIEF = "serpapi/naver-ai-overview";

describe("질문 하나의 이번 주 답 (광주 치과 12/13)", () => {
  const sp = questionSpread(weeks()[0]);
  it("GenRank 답 속 이름 31개 중 '네이버 예약'은 가게가 아니라 빼고 30곳: AI 하나에서만 26곳, 둘 4곳, 셋 이상 0곳", () => {
    expect(sp.platforms).toEqual(["네이버 예약"]);
    expect([sp.total, sp.one, sp.two, sp.threePlus]).toEqual([30, 26, 4, 0]);
  });
  it("AI별 가게 수 (합 34 = 26 + 4×2, 네이버 AI탭은 11개 중 '네이버 예약' 빼고 10)", () => {
    expect(sp.perModel).toEqual({ [CLAUDE]: 8, [GEMINI]: 8, [GPT]: 2, [GAIO]: 6, [TAB]: 10, [BRIEF]: 0 });
  });
  it("두 AI가 같이 부른 4곳", () => {
    expect(sp.shared.map((s) => s.name).sort()).toEqual(["365굿플란트치과의원", "광주 완플란트치과의원", "더블엠구강악안면외과치과의원", "제이엘치과의원"].sort());
  });
  it("AI마다 1번째로 부른 곳", () => {
    const first = Object.fromEntries(sp.firstByModel.map((f) => [f.model, f.shop.name]));
    expect(first[CLAUDE]).toBe("대성치과의원");
    expect(first[GPT]).toBe("조선대학교 치과병원");
    expect(first[GEMINI]).toBe("미르치과병원");
    expect(first[TAB]).toBe("수완스타치과의원 광주");
  });
});

describe("광주 완플란트치과의원 출석부", () => {
  const ov = overview();
  const L = buildLedger({ results: weeks(), history: history(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
  const row = (id: string) => L.rows.find((r) => r.modelId === id)!;
  const seq = (id: string) => row(id).stamps.map((s) => (s.state === "named" ? s.rank : s.state === "unmeasured" ? "x" : "-"));

  it("분모: 4주 동안 가게 이름을 한 번도 안 댄 네이버 AI 브리핑을 빼서 5", () => {
    expect(L.denominator).toBe(5);
    expect(row(BRIEF).namesShops).toBe(false);
  });
  it("12/13에 이름을 부른 AI 2개 (구글 1번째, AI탭 10번째)", () => {
    expect(L.namedNow).toBe(2);
    expect(row(GAIO).now.rank).toBe(1);
    expect(row(TAB).now.rank).toBe(10);
  });
  it("GenRank 광주 치과 3위 (overview regions[])", () => {
    expect(L.rank).toMatchObject({ rank: 3, week: "2026-12-13" });
  });
  it("8주 도장", () => {
    expect(L.weeks[0]).toBe("2026-10-25");
    expect(seq(GAIO)).toEqual(["-", "-", 8, 2, 6, 2, 4, 1]);
    expect(seq(TAB)).toEqual(["-", 4, 10, 2, 5, 2, 6, 10]);
    expect(seq(GEMINI)).toEqual(["x", "x", "x", 4, "-", "-", "-", "-"]);
    expect(row(GEMINI).firstWeek).toBe("2026-11-15");
  });
  it("최근 4주 칸은 cells_4w 그대로", () => {
    expect(row(GAIO).four).toMatchObject({ trials: 4, mentions: 4, meanRank: 3.25 });
    expect(row(TAB).four).toMatchObject({ trials: 4, mentions: 4, meanRank: 5.75 });
    expect(row(GPT).four?.mentions).toBe(0);
  });
  it("cells_4w 횟수 = 도장 표 마지막 4주 도장 수", () => {
    for (const r of L.rows) {
      if (!r.four) continue;
      const last4 = r.stamps.slice(-4).filter((s) => s.state === "named").length;
      expect(last4, r.label).toBe(r.four.mentions);
    }
  });
  it("지난주와 비교", () => {
    expect(row(GAIO).change).toBe("up");
    expect(row(TAB).change).toBe("down");
    expect(row(GPT).change).toBe("none");
  });
  it("4주 링크 수 (답마다 같은 주소는 한 번, 괄호는 서로 다른 글)", () => {
    const n = (id: string) => [row(id).links.total, row(id).links.distinct];
    expect(n(BRIEF)).toEqual([25, 14]);
    expect(n(GPT)).toEqual([11, 10]);
    expect(n(CLAUDE)).toEqual([18, 12]);
    expect(n(GEMINI)).toEqual([20, 11]);
    expect(n(GAIO)).toEqual([9, 7]);
    expect(n(TAB)).toEqual([72, 36]);
  });
  it("도메인 묶음 합 = 링크 수", () => {
    for (const r of L.rows) expect(r.links.groups.reduce((a, g) => a + g.count, 0)).toBe(r.links.total);
  });
  it("링크 도장: 네이버 AI탭이 4주 모두 우리 플레이스에 링크", () => {
    expect(row(TAB).stamps.slice(-4).every((s) => s.link)).toBe(true);
    expect(row(TAB).ourLinks.some((l) => l.url.includes("1675858477"))).toBe(true);
    expect(row(GPT).ourLinks).toHaveLength(0);
  });
  it("브리핑 링크는 블로그 글이 18개로 가장 많다", () => {
    const g = row(BRIEF).links.groups[0];
    expect([g.label, g.count]).toEqual(["블로그 글", 18]);
  });
  it("다른 치과가 직접 쓴 블로그(blog.theeasydent.com)는 '기타'가 아니라 '다른 가게가 직접 쓴 글'", () => {
    const g = row(BRIEF).links.groups.find((x) => x.domains.includes("blog.theeasydent.com"));
    expect([g?.kind, g?.label, g?.count]).toEqual(["other-shop", "다른 가게가 직접 쓴 글", 6]);
  });
  it("Claude는 치과 비교 사이트(dentstat) 16개", () => {
    expect(row(CLAUDE).links.groups.find((g) => g.kind === "dental-compare")?.count).toBe(16);
  });
  it("AI가 소개한 말 (원문 그대로)", () => {
    expect(row(TAB).quote).toContain("치평동에서 화요일이나 목요일 저녁에");
    expect(row(GAIO).quote).toBe("3D CT·구강스캐너 진단과 자체 기공소 운영을 갖추고 있으며, 무료 야외 주차장을 지원합니다.");
  });
  it("안 불러 준 AI는 대신 부른 곳을 보여 준다", () => {
    expect(row(GPT).instead[0]).toMatchObject({ name: "조선대학교 치과병원", rank: 1 });
    expect(row(GAIO).instead).toHaveLength(0);
  });
});

describe("빠진 자료", () => {
  it("도장은 늘 8칸: 받은 4주는 결과로, 못 받은 앞 4주는 '측정 안 함'", () => {
    const ov = overview();
    const L = buildLedger({ results: weeks(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
    expect(L.weeks).toHaveLength(8);
    expect(L.weeks[7]).toBe("2026-12-13");
    expect(L.hasHistory).toBe(false);
    for (const r of L.rows) expect(r.stamps.slice(0, 4).every((s) => s.state === "unmeasured")).toBe(true);
  });
  it("결과로 찍은 도장과 GenRank history 도장이 같은 주에서 일치한다", () => {
    const ov = overview();
    const fromResults = buildLedger({ results: weeks(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
    const fromHistory = buildLedger({ results: weeks().slice(0, 1), history: history(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
    for (const r of fromResults.rows) {
      const h = fromHistory.rows.find((x) => x.modelId === r.modelId)!;
      for (const i of [4, 5, 6]) {
        expect([r.modelId, r.stamps[i].state, r.stamps[i].rank]).toEqual([r.modelId, h.stamps[i].state, h.stamps[i].rank]);
      }
    }
  });
  it("지난주 결과가 없으면 변화는 '모름'", () => {
    const ov = overview();
    const L = buildLedger({ results: weeks().slice(0, 1), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
    expect(L.rows.every((r) => r.change === "unknown")).toBe(true);
    expect(L.weeksFetched).toBe(1);
  });
  it("표 한 줄에 나온 가게는 머리 줄과 짝지어 보여 준다 (제주 카페 12/13 네이버 AI 브리핑)", () => {
    const t = "| 카페 유형 | 추천 카페 예시 | 주요 특징 |\n|---|---|---|\n| 빈티지/감성 | 평균이하, 윈드스톤, 제주 카페 기록 | 구옥 개조, 아늑한 분위기 |";
    expect(quoteFor(t, ["윈드스톤"])).toBe("카페 유형: 빈티지/감성, 주요 특징: 구옥 개조, 아늑한 분위기");
  });
  it("머리 줄이 없는 표 줄은 쓰지 않는다", () => {
    expect(quoteFor("| 빈티지 | 윈드스톤 | 구옥 |", ["윈드스톤"])).toBeUndefined();
  });
  it("답 글이 비어도 깨지지 않는다", () => {
    expect(quoteFor(null, ["가게"])).toBeUndefined();
    expect(quoteFor("", ["가게"])).toBeUndefined();
  });
});

describe("화면끼리 같은 가게 수", () => {
  it("4주 답에 나온 가게: 지금 AI 6개 답만, 서비스 이름 빼고 63곳 (옛 AI 답, '네이버 예약' 제외)", async () => {
    const { questionEntities } = await import("../src/service.js");
    const es = questionEntities(weeks());
    expect(es).toHaveLength(63);
    expect(es.some((e) => e.name === "네이버 예약")).toBe(false);
  });
});
