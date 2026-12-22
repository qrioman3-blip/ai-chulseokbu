// 폐업 뒤에도 출석: 폐업 기록만 있는 가게를 폐업일 뒤로도 AI가 몇 주나 불렀는지
import { describe, expect, it } from "vitest";
import { ghostOf, type Ghost } from "../src/ghost.js";
import type { History } from "../src/genrank.js";
import type { FactCheck } from "../src/factcheck.js";
import { cardsBlock } from "../src/views/home.js";
import { factPage } from "../src/views/facts.js";
import { history, weeks, WAN } from "./helpers.js";

const CLAUDE = "anthropic/claude-haiku-5.5";
/** 울트라 마린처럼: 가게가 안 나온 주는 points에 아예 없다 */
const sparse: History = {
  meta: { week_start: "2026-12-20" }, entities: [{ id: "u", name: "울트라 마린" }],
  points: [
    ["2026-11-01", 6], ["2026-11-22", 5], ["2026-11-29", 3], ["2026-12-06", 7], ["2026-12-13", 4], ["2026-12-20", 1],
  ].map(([w, r]) => ({ week_start: w as string, entity_id: "u", model_id: CLAUDE, mentioned: true, rank: r as number }))
    .concat([{ week_start: "2026-12-20", entity_id: "u", model_id: "serpapi/bing-copilot", mentioned: true, rank: 1 }]),
};

describe("폐업 뒤에도 출석", () => {
  it("최근 측정 주에서 8주를 거꾸로 세고, 안 나온 주도 측정 주로 센다", () => {
    const g = ghostOf(sparse, "u", "20260604")!;
    expect(g.weeks.map((w) => w.week)).toEqual(["2026-10-25", "2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29", "2026-12-06", "2026-12-13"].slice(1).concat("2026-12-20"));
    expect(g.measured).toBe(8);
    expect(g.named).toBe(6);
    expect(g.days).toBe(199);
    expect(g.models).toEqual(["Claude"]); // 패널 밖 AI(빙 코파일럿)는 안 셈
    expect(g.weeks.at(-1)!.rank).toBe(1);
  });
  it("폐업일 전 주는 세지 않고, 폐업 뒤 한 번도 안 불렸으면 없음", () => {
    const g = ghostOf(sparse, "u", "20261125")!;
    expect(g.measured).toBe(4);
    expect(g.named).toBe(4);
    expect(g.weeks.filter((w) => !w.afterClose).length).toBe(4);
    expect(ghostOf(sparse, "u", "20261220")).toBeUndefined();
    expect(ghostOf(sparse, "u", "날짜 아님")).toBeUndefined();
  });
  it("실제 history 응답 모양(안 부른 주도 mentioned:false로 옴)에서도 같은 규칙", () => {
    const g = ghostOf(history(), WAN, "20261031");
    expect(g?.measured).toBe(7);
    expect(g!.named).toBeLessThanOrEqual(7);
  });
});

const ghost = (): Ghost => ghostOf(sparse, "u", "20260604")!;
const jeju: FactCheck = {
  slug: "places-cafes--jeju", week: "2026-12-20", checkedAt: "2026-12-21T05:00:00Z", services: [], perModel: [],
  rows: [
    { id: "u", name: "울트라 마린", models: [{ id: CLAUDE, rank: 1 }], status: "closed", record: { name: "울트라마린", address: "제주특별자치도 제주시 애월읍", status: "폐업", licensedOn: "", closedOn: "20260604" } },
    { id: "p", name: "윈드스톤", models: [{ id: "openai/gpt-6-luna", rank: 2 }], status: "open" },
  ],
  totals: { open: 1, closed: 1, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0 },
};

describe("화면에 보이는 폐업 뒤 출석", () => {
  it("첫 화면 카드 제목이 '폐업 기록 199일 뒤에도 Claude가 1번째로 추천'", () => {
    const h = cardsBlock([{ slug: "places-cafes--jeju", label: "제주 카페 및 베이커리", place: "제주", week: "2026-12-20", fc: jeju, ghost: { id: "u", g: ghost() } }]);
    expect(h).toContain("<b>폐업 기록 199일 뒤에도 Claude가 1번째로 추천</b>");
    expect(h).toContain("폐업 뒤 최근 8주 중 <b>6주</b> AI 답에 나옴");
  });
  it("사실 확인 화면: 폐업 가게 줄에 8주 도장 줄, 다음 주에 다시 볼 이유", () => {
    const h = factPage({ slug: "places-cafes--jeju", place: "제주특별자치도", category: "카페", latest: weeks()[0], fc: jeju, findHref: "/", ghosts: new Map([["u", ghost()]]) });
    expect(h).toContain(`class="gstrip"`);
    expect((h.match(/class="gwk/g) ?? []).length).toBe(8);
    expect(h).toContain("폐업 기록 <b>199일</b> 뒤인 이번 측정까지");
    expect(h).toContain("다음 주에도 부를까?");
  });
});
