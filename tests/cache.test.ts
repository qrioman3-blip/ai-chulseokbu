import { describe, expect, it } from "vitest";
import { currentWeekStart, ttlForWeek } from "../src/genrank.js";
import { cacheHeader } from "../src/routes.js";

const KST = (s: string) => Date.parse(s + "+09:00");

describe("주 단위 캐시", () => {
  it("이번 주(일요일 KST) 계산", () => {
    expect(currentWeekStart(KST("2026-12-18T16:00:00"))).toBe("2026-12-13");
    expect(currentWeekStart(KST("2026-12-20T00:30:00"))).toBe("2026-12-20");
  });
  it("이번 주 응답은 다음 일요일 06:00 KST까지", () => {
    expect(ttlForWeek("2026-12-13", KST("2026-12-19T06:00:00"))).toBe(24 * 3600);
  });
  it("일요일인데 아직 지난주 응답이면 1시간만", () => {
    expect(ttlForWeek("2026-12-13", KST("2026-12-20T07:00:00"))).toBe(3600);
  });
  it("CDN 헤더", () => {
    expect(cacheHeader("2026-12-13", KST("2026-12-19T06:00:00"))).toContain("s-maxage=86400");
    expect(cacheHeader("2026-12-13", KST("2026-12-20T07:00:00"))).toContain("s-maxage=3600");
    expect(cacheHeader(undefined)).toContain("s-maxage=600");
  });
});
