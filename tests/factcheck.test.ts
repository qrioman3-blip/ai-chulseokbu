import { beforeEach, describe, expect, it } from "vitest";
import { _resetFactCache, checkName, factTerms, namedThisWeek, needsRun, runFactCheck, type FactCheck } from "../src/factcheck.js";
import { _resetLicenseCache } from "../src/license.js";
import type { Region, Results } from "../src/genrank.js";
import { regions, weeks } from "./helpers.js";

const all = regions();
const gwangju = all.find((r) => r.slug === "gwangju") as Region;
const DENTAL = "services-health-dental";

type Row = { BPLC_NM: string; ROAD_NM_ADDR: string; SALS_STTS_NM: string; CLSBIZ_YMD?: string };
const open = (name: string, addr: string): Row => ({ BPLC_NM: name, ROAD_NM_ADDR: addr, SALS_STTS_NM: "영업/정상" });
const closed = (name: string, addr: string, on: string): Row => ({ BPLC_NM: name, ROAD_NM_ADDR: addr, SALS_STTS_NM: "폐업", CLSBIZ_YMD: on });

/** 행정안전부 인허가 API 흉내: 이름 LIKE, 도로명 주소 LIKE, 100건까지만 돌려줌 */
function fakeLicense(table: Record<string, Row[]>, opts: { fail?: string[]; calls?: string[] } = {}): typeof fetch {
  return (async (input: string | URL) => {
    const u = new URL(String(input));
    const service = u.pathname.split("/")[2];
    const term = u.searchParams.get("cond[BPLC_NM::LIKE]") ?? "";
    const addr = u.searchParams.get("cond[ROAD_NM_ADDR::LIKE]");
    opts.calls?.push(`${service}:${term}${addr ? "@" + addr : ""}`);
    if (opts.fail?.includes(service)) throw new Error("reset");
    // 실제 API처럼 띄어쓰기까지 그대로 비교한다 ("예담치과의원"으로는 "예담 치과의원"이 안 걸림)
    const hits = (table[service] ?? []).filter((r) => r.BPLC_NM.includes(term) && (!addr || r.ROAD_NM_ADDR.includes(addr)));
    const page = hits.slice(0, 100);
    return new Response(JSON.stringify({ response: { header: { resultCode: "0" }, body: { totalCount: hits.length, items: page.length ? { item: page } : "" } } }));
  }) as typeof fetch;
}

const deadline = () => Date.now() + 5000;

beforeEach(() => {
  process.env.DATAGOKR_KEY = "test";
  _resetLicenseCache();
  _resetFactCache();
});

describe("사실 확인: 검색어", () => {
  it("붙어 있는 지역 이름과 괄호를 떼고 전체 이름으로 먼저 찾는다", () => {
    expect(factTerms("광주예담치과의원")).toEqual({ full: ["예담치과의원"], core: ["예담"] });
    expect(factTerms("보스턴바우치과의원 (광주 소재)").full).toEqual(["보스턴바우치과의원"]);
  });
  it("괄호 속 한글 이름, 앞에 붙은 업종 말, 띄어 쓴 공식 이름까지", () => {
    expect(factTerms("LEEVO Hair Busan Seomyeon (르에보 서면점)")).toEqual({ full: ["르에보서면점"], core: ["르에보", "에보"] });
    expect(factTerms("카페 윈드스톤").core[0]).toBe("윈드스톤");
  });
});

describe("사실 확인: 가게 하나", () => {
  it("이 동네에 같은 이름으로 영업 중이면 영업 중", async () => {
    const f = fakeLicense({ clinics: [open("완플란트치과의원", "전남광주통합특별시 서구 상무중앙로34번길 2")] });
    const c = await checkName("광주 완플란트치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("open");
    expect(c.sameName).toBe(1);
  });
  it("이 동네엔 폐업 기록만 있으면 폐업", async () => {
    const f = fakeLicense({ clinics: [closed("가나치과의원", "전남광주통합특별시 북구 우치로 1", "20240301")] });
    const c = await checkName("가나치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("closed");
    expect(c.record?.closedOn).toBe("20240301");
  });
  it("같은 이름이 다른 지역에만 있으면 그 지역을 알려 준다 (통합특별시의 목포는 광주가 아님)", async () => {
    const f = fakeLicense({
      clinics: [open("이한치과의원", "경기도 성남시 분당구 내정로165번길 50"), closed("이한치과의원", "경상남도 창원시 의창구 1", "20200101")],
      hospitals: [open("다라치과병원", "전남광주통합특별시 목포시 백년대로 319")],
    });
    const c = await checkName("이한치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c).toMatchObject({ status: "elsewhere", where: "경기도 성남시" });
    const d = await checkName("다라치과병원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(d).toMatchObject({ status: "elsewhere", where: "전남광주통합특별시 목포시" });
  });
  it("전체 이름으로 안 걸리면 고유한 부분으로 이 시도 안을 다시 찾는다", async () => {
    const calls: string[] = [];
    const f = fakeLicense({ clinics: [open("예담 치과의원", "전남광주통합특별시 남구 봉선로 1")] }, { calls });
    const c = await checkName("광주예담치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("open");
    expect(calls).toContain("clinics:예담@전남광주통합특별시");
  });
  it("공공데이터포털이 답을 안 하면 없다고 하지 않고 '확인 못 함'", async () => {
    const f = fakeLicense({ clinics: [] }, { fail: ["hospitals"] });
    const c = await checkName("마바치과병원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("unknown");
  });
  it("100건 넘게 걸려 잘렸으면 '확인 못 함'", async () => {
    const many = Array.from({ length: 120 }, (_, i) => open(`사아${i}치과의원`, "전남광주통합특별시 서구 1"));
    const f = fakeLicense({ clinics: many });
    const c = await checkName("사아치과", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("unknown");
  });
  it("어디에도 없으면 인허가 자료에 없음", async () => {
    const f = fakeLicense({});
    const c = await checkName("자차치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("none");
  });
});

describe("사실 확인: 질문 하나", () => {
  const latest = (): Results => weeks()[0];
  it("이번 주 답에 나온 가게는 지금 측정하는 AI 답만, 서비스 이름은 빼고 센다", () => {
    const named = namedThisWeek(latest());
    expect(named.length).toBeGreaterThan(10);
    expect(named.some((n) => /네이버|카카오|모두닥/.test(n.name))).toBe(false);
  });
  it("AI마다 몇 곳이 확인됐는지 세고, 지난번에 끝낸 가게는 다시 묻지 않는다", async () => {
    const calls: string[] = [];
    const f = fakeLicense({ clinics: [open("완플란트치과의원", "전남광주통합특별시 서구 상무중앙로34번길 2")] }, { calls });
    const first = await runFactCheck(latest(), "services-health-dental--gwangju", DENTAL, gwangju, undefined, { fetcher: f, budgetMs: 5000 });
    const sum = Object.values(first.totals).reduce((a, b) => a + b, 0);
    expect(sum).toBe(first.rows.length);
    expect(first.rows.find((r) => r.name.includes("완플란트"))?.status).toBe("open");
    for (const m of first.perModel) expect(Object.values(m.counts).reduce((a, b) => a + b, 0)).toBe(m.named);
    calls.length = 0;
    _resetFactCache();
    const again = await runFactCheck(latest(), "services-health-dental--gwangju", DENTAL, gwangju, undefined, { fetcher: f, budgetMs: 5000, prev: first });
    expect(calls).toEqual([]);
    expect(again.totals).toEqual(first.totals);
  });
  it("'확인 못 함'이 남았을 때만 15분 뒤 다시 돈다", () => {
    const base = { totals: { open: 3, closed: 0, elsewhere: 0, similar: 0, none: 0, unknown: 0 }, checkedAt: "2026-12-21T00:00:00Z" } as FactCheck;
    expect(needsRun(undefined)).toBe(true);
    expect(needsRun(base, Date.parse("2026-12-22T00:00:00Z"))).toBe(false);
    const part = { ...base, totals: { ...base.totals, unknown: 2 } };
    expect(needsRun(part, Date.parse("2026-12-21T00:10:00Z"))).toBe(false);
    expect(needsRun(part, Date.parse("2026-12-21T00:16:00Z"))).toBe(true);
  });
});
