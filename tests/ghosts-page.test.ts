// 전국 모아 보기: 여러 지역 사실 확인을 모아 폐업 기록만 있는 곳을 한 화면에
import { describe, expect, it } from "vitest";
import { ghostOf } from "../src/ghost.js";
import type { FactCheck, FactRow } from "../src/factcheck.js";
import type { History } from "../src/genrank.js";
import { ghostItems, ghostsPage, ghostTotals, type GhostRegion } from "../src/views/ghosts.js";

const CLAUDE = "anthropic/claude-haiku-5.5";
const row = (id: string, name: string, status: FactRow["status"], closedOn = ""): FactRow => ({
  id, name, models: [{ id: CLAUDE, rank: 1 }], status,
  ...(status === "closed" ? { record: { name, address: "어딘가 1", status: "폐업", licensedOn: "20200101", closedOn } } : {}),
});
const fc = (slug: string, rows: FactRow[]): FactCheck => {
  const totals = { open: 0, closed: 0, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0 };
  for (const r of rows) totals[r.status]++;
  return { slug, week: "2026-12-20", checkedAt: "2026-12-21T03:30:00Z", rows, totals, perModel: [], services: ["휴게음식점"] };
};
const hist = (id: string, weeks: string[]): History => ({
  meta: { week_start: "2026-12-20" }, entities: [{ id, name: id }],
  points: weeks.map((w) => ({ week_start: w, entity_id: id, model_id: CLAUDE, mentioned: true, rank: 2 })),
});
const latest = (slug: string) => ({ week_start: "2026-12-20", question: { slug, text: "카페 추천" }, responses: [], entities: [] }) as never;

describe("전국 모아 보기", () => {
  const jeju: GhostRegion = { slug: "places-cafes--jeju", regionSlug: "jeju", place: "제주특별자치도", latest: latest("places-cafes--jeju"),
    fc: fc("places-cafes--jeju", [row("a", "울트라 마린", "closed", "20260604"), row("b", "옛바다", "closed", "20220516"), row("c", "영업카페", "open")]),
    ghosts: new Map([["a", ghostOf(hist("a", ["2026-11-29", "2026-12-06", "2026-12-13", "2026-12-20"]), "a", "20260604")!],
      ["b", ghostOf(hist("b", ["2026-12-20"]), "b", "20220516")!]]) };
  const busan: GhostRegion = { slug: "places-cafes--busan", regionSlug: "busan", place: "부산광역시", latest: latest("places-cafes--busan"),
    fc: fc("places-cafes--busan", [row("a", "울트라 마린", "closed", "20260604"), row("d", "옛카페", "closed", "20240101"), row("e", "새카페", "unknown")]), ghosts: new Map() };
  const seoul: GhostRegion = { slug: "places-cafes--seoul-mapo", regionSlug: "seoul-mapo", place: "서울특별시 마포구", ghosts: new Map() };

  it("같은 가게는 한 번만, 폐업 뒤에도 많이 불린 곳 먼저", () => {
    const xs = ghostItems([jeju, busan, seoul]);
    expect(xs.map((x) => x.r.name)).toEqual(["울트라 마린", "옛바다", "옛카페"]);
  });
  it("확인한 곳, 폐업 기록만, 폐업 뒤에도 불린 곳, 가장 오래된 곳을 센다", () => {
    const t = ghostTotals([jeju, busan, seoul]);
    expect(t).toMatchObject({ regions: 3, done: 2, checked: 5, open: 1, closed: 3, ghosts: 2 });
    expect(t.oldest?.r.name).toBe("옛바다");
  });
  it("화면: 지역별 표, 확인 중인 지역, 지도 알리기, 다음 주 알림", () => {
    const h = ghostsPage({ categoryKey: "places-cafes", label: "카페", regions: [jeju, busan, seoul] });
    expect(h).toMatch(/og:image" content="https:\/\/ai-chulseokbu\.vercel\.app\/og\/ghosts\/places-cafes\.png\?w=/);
    expect(h).toContain("AI가 아직 부르는<br>문 닫은 카페");
    expect(h).toContain("<b>맞춰 본 5곳 중 3곳 폐업 기록만</b>그중 2곳은");
    expect(h).toContain("옛바다(제주), 폐업 기록 1,679일 뒤에도");
    expect(h).toContain('<a href="/q/places-cafes--seoul-mapo">서울 마포구</a></td><td colspan="4">확인하는 중');
    expect(h).toContain("네이버 지도에서 폐업 알리기");
    expect(h).toContain("/cal.ics?path=%2Fghosts%2Fplaces-cafes");
    expect(h).toContain('<link rel="canonical" href="https://ai-chulseokbu.vercel.app/ghosts/places-cafes">');
  });
});
