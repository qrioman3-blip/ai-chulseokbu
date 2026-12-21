// 데이터를 보여 주는 곳마다 그 데이터가 나온 GenRank.com 페이지(질문, 가게, 업종)로 갈 수 있는지
import { describe, expect, it } from "vitest";
import { buildLedger } from "../src/ledger.js";
import { grUrl } from "../src/html.js";
import { shopPage } from "../src/views/shop.js";
import { factPage } from "../src/views/facts.js";
import type { FactCheck } from "../src/factcheck.js";
import { history, overview, weeks } from "./helpers.js";

const Q = "https://www.genrank.com/ko-kr/q/services-health-dental--gwangju";
const C = "https://www.genrank.com/ko-kr/c/services-health-dental/r/gwangju";

describe("GenRank.com 원래 페이지 링크", () => {
  it("주소 모양: 질문 /q/, 가게 /e/(한글은 인코딩), 업종 /c/.../r/...", () => {
    expect(grUrl.question("services-health-dental--gwangju")).toBe(Q);
    expect(grUrl.category("services-health-dental", "gwangju")).toBe(C);
    expect(grUrl.entity("광주-완플란트치과의원-gwangju")).toBe(
      "https://www.genrank.com/ko-kr/e/%EA%B4%91%EC%A3%BC-%EC%99%84%ED%94%8C%EB%9E%80%ED%8A%B8%EC%B9%98%EA%B3%BC%EC%9D%98%EC%9B%90-gwangju");
  });

  it("가게 화면: 머리의 출처가 질문 페이지가 아니라 가게 페이지, 질문과 업종 순위 페이지도 링크", () => {
    const ov = overview();
    const L = buildLedger({ results: weeks(), history: history(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
    const page = { mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped", reason: "" }, receipts: [], stale: false } as any;
    const h = shopPage(page);
    const E = grUrl.entity(ov.entity.slug);
    expect(h).toContain(`<div class="src">출처: <a href="${E}"`);
    expect(h).toContain(`href="${Q}"`);
    expect(h).toContain(`href="${C}"`);
    // 대신 부른 곳 이름도 가게 페이지로
    const inst = L.rows.flatMap((r) => r.instead).find((x) => x.slug);
    expect(inst).toBeDefined();
    expect(h).toContain(`href="${grUrl.entity(inst!.slug!)}"`);
  });

  it("사실 확인 화면: 확인한 가게 이름마다 GenRank.com 가게 페이지", () => {
    const latest = weeks()[0];
    const e = latest.entities[0];
    const fc: FactCheck = {
      slug: "services-health-dental--gwangju", week: latest.week_start, checkedAt: "2026-12-21T03:30:00Z",
      rows: [{ id: e.id, name: e.name, models: [{ id: "openai/gpt-6-luna", rank: 1 }], status: "open", record: { name: e.name, address: "광주광역시 서구", status: "영업/정상", licensedOn: "", closedOn: "" } }],
      totals: { open: 1, closed: 0, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0 },
      perModel: [], services: ["의원", "병원"],
    };
    const h = factPage({ slug: "services-health-dental--gwangju", place: "광주광역시", category: "치과", latest, fc, findHref: "/" });
    expect(h).toContain(`href="${grUrl.entity(e.slug)}"`);
    expect(h).toContain(`<div class="src">출처: <a href="${Q}"`);
    expect(h).toContain(`href="${C}"`);
  });
});
