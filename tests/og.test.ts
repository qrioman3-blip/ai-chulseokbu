// 링크 미리보기 그림: 화면마다 og:image가 있고, 그림이 실제 PNG로 그려지는지
import { describe, expect, it } from "vitest";
import { buildLedger } from "../src/ledger.js";
import { clip, factOg, ghostsOg, nameSize, png, shopOg } from "../src/og.js";
import { shopPage } from "../src/views/shop.js";
import { factPage } from "../src/views/facts.js";
import { history, overview, weeks } from "./helpers.js";

const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

describe("og:image", () => {
  it("가게 화면과 사실 확인 화면에 절대 주소 og:image, 큰 카드 트위터 메타", () => {
    const ov = overview();
    const L = buildLedger({ results: weeks(), history: history(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
    const h = shopPage({ mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped", reason: "" }, receipts: [], stale: false } as any);
    expect(h).toContain(`<meta property="og:image" content="https://ai-chulseokbu.vercel.app/og/s/services-health-dental--gwangju/${ov.entity.id}.png?w=${L.latestWeek}">`);
    expect(h).toContain(`<meta name="twitter:card" content="summary_large_image">`);
    expect(h).toContain(`<link rel="canonical" href="https://ai-chulseokbu.vercel.app/s/services-health-dental--gwangju/${ov.entity.id}">`);
    const f = factPage({ slug: "services-health-dental--gwangju", place: "광주", category: "치과", latest: weeks()[0], findHref: "/" });
    expect(f).toMatch(/og:image" content="https:\/\/ai-chulseokbu\.vercel\.app\/og\/q\/services-health-dental--gwangju\.png\?w=2026-12-13&amp;c=0"/);
    // 화면마다 제목, 설명, 주소가 다름
    const meta = (x: string) => [x.match(/<title>([^<]*)/)?.[1], x.match(/name="description" content="([^"]*)/)?.[1], x.match(/rel="canonical" href="([^"]*)/)?.[1]];
    const [st, sd, sc] = meta(h), [ft, fd, fc] = meta(f);
    expect(st).toContain(ov.entity.name);
    expect(ft).toBe("AI가 추천한 광주 치과, 실제로 문을 열었을까? | AI 출석부");
    expect(new Set([st, ft]).size).toBe(2);
    expect(new Set([sd, fd]).size).toBe(2);
    expect(fc).toBe("https://ai-chulseokbu.vercel.app/q/services-health-dental--gwangju");
    expect(sc).not.toBe(fc);
  });

  it("긴 이름은 줄이고 글자를 작게", () => {
    expect(clip("가나다라마", 4)).toBe("가나다…");
    expect(nameSize("광주 완플란트치과의원")).toBe(72);
    expect(nameSize("LEEVO Hair Busan Seomyeon 르에보 서면점")).toBeLessThan(72);
  });

  it("가게 그림과 사실 확인 그림이 1200×630 PNG로 그려짐", async () => {
    const stamps = [{ modelId: "serpapi/naver-ai-overview", state: "off" as const }, { modelId: "openai/gpt-6-luna", state: "named" as const, rank: 2 }, { modelId: "anthropic/claude-haiku-5.5", state: "not" as const }];
    const a = new Uint8Array(await png(shopOg({ name: "광주 완플란트치과의원", place: "광주 치과", week: "12/20", named: 3, denominator: 5, rank: 2, stamps }), "no-store").arrayBuffer());
    expect(isPng(a)).toBe(true);
    // IHDR 가로·세로
    const dv = new DataView(a.buffer);
    expect([dv.getUint32(16), dv.getUint32(20)]).toEqual([1200, 630]);
    const b = new Uint8Array(await png(factOg({ place: "제주", category: "카페 및 베이커리", week: "12/20", total: 55, open: 29, unknown: 0, bad: [{ label: "폐업 기록만", n: 3 }] }), "no-store").arrayBuffer());
    expect(isPng(b)).toBe(true);
    const c = new Uint8Array(await png(ghostsOg({ label: "카페", week: "12/20", regions: 12, checked: 493, closed: 15, called: 15,
      top: [{ name: "옛바다", place: "대전", days: 1049, named: 8, measured: 8 }] }), "no-store").arrayBuffer());
    expect(isPng(c)).toBe(true);
    const d = new Uint8Array(await png(ghostsOg({ label: "카페", week: "12/20", regions: 12, checked: 509, closed: 15, called: 15, top: [], taken: 5,
      seats: [{ old: "울트라 마린", now: "우투아(UTUA)", place: "제주", oldWeeks: 6, nowWeeks: 3, measured: 8 }] }), "no-store").arrayBuffer());
    expect(isPng(d)).toBe(true);
  }, 20000);
});

describe("첫 HTML에 스타일", () => {
  it("화면 크기별 배치(@media)와 viewport가 HTML 안에 있음", async () => {
    const { layout } = await import("../src/html.js");
    const h = layout({ title: "t", description: "d", body: "" });
    expect(h).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">');
    expect(h).toMatch(/<style>[\s\S]*@media \(min-width:980px\)[\s\S]*<\/style>/);
    expect(h).not.toContain('<link rel="stylesheet"');
  });
});
