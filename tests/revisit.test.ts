// 매주 다시 오게: 지난번 본 주와 비교(?seen=), 일요일 아침 캘린더 알림(/cal.ics)
import { describe, expect, it } from "vitest";
import { fold, nextSunday9, shopCalendar } from "../src/calendar.js";
import { buildLedger, sinceSeen } from "../src/ledger.js";
import { calRoute, parseSeen } from "../src/routes.js";
import { shopPage } from "../src/views/shop.js";
import { WAN, history, overview, weeks } from "./helpers.js";

const GEMINI = "google/gemini-3.5-flash-lite", GAIO = "serpapi/google-ai-overview", TAB = "serpapi/naver-ai-mode";
const ov = overview();
const L = buildLedger({ results: weeks(), history: history(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: "services-health-dental" });
const label = (id: string) => L.rows.find((r) => r.modelId === id)!.label;
const kindOf = (s: ReturnType<typeof sinceSeen>, id: string) => s.rows.find((r) => r.label === label(id))!.kind;

describe("지난번 본 주 이후 (광주 완플란트, 출석부 도장과 같은 값)", () => {
  it("11/15에 본 사람: 구글 2→1 앞으로, AI탭 2→10 뒤로, Gemini 4번째 → 안 부름", () => {
    const s = sinceSeen(L, "2026-11-15");
    expect(s.inWindow).toBe(true);
    expect(kindOf(s, GAIO)).toBe("up");
    expect(kindOf(s, TAB)).toBe("down");
    expect(kindOf(s, GEMINI)).toBe("lost");
  });
  it("10/25에 본 사람: 그 주 Gemini는 측정 전이라 비교 못 함, 구글은 새로 부름", () => {
    const s = sinceSeen(L, "2026-10-25");
    expect(kindOf(s, GEMINI)).toBe("unknown");
    expect(kindOf(s, GAIO)).toBe("new");
  });
  it("8주 밖이거나 이번 주 이후 날짜는 비교하지 않음", () => {
    expect(sinceSeen(L, "2026-10-18").inWindow).toBe(false);
    expect(sinceSeen(L, "2026-12-13").inWindow).toBe(false);
    expect(sinceSeen(L, "2026-11-16").inWindow).toBe(false);
  });
  it("가게 이름을 안 대는 AI는 비교에서 빠짐 (분모와 같게)", () => {
    expect(sinceSeen(L, "2026-11-15").rows).toHaveLength(L.denominator);
  });
  it("화면: seen이 있으면 바뀐 AI 줄이 먼저, 없으면 빈 자리만", () => {
    const page = { mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped" }, receipts: [], stale: false } as any;
    const withSeen = shopPage(page, "2026-11-15");
    expect(withSeen).toContain("지난번 본 11/15 이후");
    expect(withSeen).toContain("2 → 1번째, 앞으로");
    const plain = shopPage(page);
    expect(plain).not.toContain("지난번 본 11/15");
    expect(plain).toContain(`data-week="2026-12-13"`);
    expect(plain).toContain(`/cal.ics?path=${encodeURIComponent(`/s/services-health-dental--gwangju/${WAN}`)}`);
  });
  it("?seen= 은 날짜 모양만 받음", () => {
    expect(parseSeen(new URL("https://x.test/s/a?seen=2026-11-15"))).toBe("2026-11-15");
    expect(parseSeen(new URL("https://x.test/s/a?seen=<script>"))).toBeUndefined();
    expect(parseSeen(new URL("https://x.test/s/a?seen=2026-13-45"))).toBeUndefined();
  });
});

describe("일요일 아침 캘린더 알림", () => {
  it("다음 일요일 09:00 KST: 토요일 밤이면 다음 날, 일요일 8시면 그날, 일요일 10시면 다음 주", () => {
    expect(nextSunday9(Date.parse("2026-12-19T13:00:00Z")).toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(nextSunday9(Date.parse("2026-12-19T23:00:00Z")).toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(nextSunday9(Date.parse("2026-12-20T01:00:00Z")).toISOString()).toBe("2026-12-27T00:00:00.000Z");
  });
  it("반복 일정 하나, 줄 끝 CRLF, 한 줄 75바이트 이하, 가게 이름 글자 규칙 지킴", () => {
    const ics = shopCalendar("https://ai-chulseokbu.vercel.app", `/s/services-health-dental--gwangju/${WAN}`, "광주 완플란트치과의원, 서구; 테스트", Date.parse("2026-12-20T15:00:00Z"));
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=SU\r\n");
    expect(ics).toContain("DTSTART:20261227T000000Z");
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("SUMMARY:AI 출석부: 광주 완플란트치과의원\\, 서구\\; 테스트");
    expect(unfolded).toContain(`URL:https://ai-chulseokbu.vercel.app/s/services-health-dental--gwangju/${WAN}`);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it("접기: 한글을 글자 중간에서 자르지 않음", () => {
    const f = fold("DESCRIPTION:" + "가".repeat(60));
    expect(f.replace(/\r\n /g, "")).toBe("DESCRIPTION:" + "가".repeat(60));
  });
  it("가게 화면 주소가 아니면 거절", async () => {
    expect(calRoute(new Request("https://x.test/cal.ics?path=https://evil.test/")).status).toBe(400);
    expect(calRoute(new Request("https://x.test/cal.ics?path=/s/a--b/../../x")).status).toBe(400);
    const ok = calRoute(new Request(`https://x.test/cal.ics?path=/s/services-health-dental--gwangju/${WAN}&name=x`));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/calendar");
    expect(await ok.text()).toContain("URL:https://x.test/s/services-health-dental--gwangju/");
  });
});

describe("했어요 → 다음 주 비교로 이어지기", () => {
  it("글 주소 남기기 칸에 이번 측정 주가 같이 실려서, 남긴 뒤 주소를 열면 그 주 이후 비교가 나옴", () => {
    const page = { mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped" }, receipts: [], stale: false } as any;
    expect(shopPage(page)).toContain(`<input type="hidden" name="seen" value="2026-12-13">`);
    expect(shopPage(page, "2026-11-15")).toContain(`<input type="hidden" name="seen" value="2026-11-15">`);
  });
});

describe("처방 링크 합계", () => {
  it("AI마다 종류별 줄의 합이 '링크 N개'와 같음", () => {
    const page = { mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped" }, receipts: [], stale: false } as any;
    const html = shopPage(page);
    const blocks = html.split('<details class="rx"').slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) {
      const total = Number(b.match(/단 링크 (\d+)개/)![1]);
      const dl = b.slice(b.indexOf('<div class="dl">'), b.indexOf("</div>", b.indexOf('<div class="dl">')));
      const sum = [...dl.matchAll(/<strong>(\d+)개<\/strong>/g)].reduce((a, m) => a + Number(m[1]), 0);
      expect(sum).toBe(total);
    }
  });
});

describe("같은 비교를 두 번 보여 주지 않기", () => {
  it("지난번 본 주가 바로 지난주면 '지난주와 비교' 칸은 뺌", () => {
    const page = { mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped" }, receipts: [], stale: false } as any;
    expect(shopPage(page, "2026-12-06")).toContain("지난번 본 12/6 이후");
    expect(shopPage(page, "2026-12-06")).not.toContain(">지난주와 비교<");
    expect(shopPage(page, "2026-11-15")).toContain("지난주와 비교");
  });
});
