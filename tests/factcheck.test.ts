import { beforeEach, describe, expect, it } from "vitest";
import { _resetFactCache, checkName, factTerms, namedThisWeek, needsRun, runFactCheck, stemsOf, NAME_RULE, type FactCheck } from "../src/factcheck.js";
import { _resetLicenseCache, _resetQuota, nextKstMidnight } from "../src/license.js";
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
  _resetQuota();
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

describe("사실 확인: 띄어쓰기, 지점 이름만 다른 곳", () => {
  it("고유한 말: 업종 꼬리와 지점 이름, 앞 동네 이름을 뗀다", () => {
    expect(stemsOf("리브아헤어남천점")).toContain("리브아");
    expect(stemsOf("인디크헤어 남포본점")).toEqual(["인디크"]);
    expect(stemsOf("모즈토리헤어 경성대점")).toEqual(["모즈토리"]);
    expect(stemsOf("전포 베이진 헤어")).toContain("베이진");
    expect(stemsOf("멋 서면점")).toEqual([]);
  });
  it("인허가에 띄어 써서 등록된 곳은 '자료에 없음'이 아니라 '이름 조금 다름'", async () => {
    const busan = all.find((r) => r.slug === "busan") as Region;
    const f = fakeLicense({ beauty_salons: [
      open("리브아 헤어 남천점", "부산광역시 수영구 수영로 381, 2층 (남천동)"),
      open("베이진 헤어", "부산광역시 부산진구 전포대로 180, 2층 (전포동)"),
      open("인디크(INDEQUE)", "부산광역시 중구 광복중앙로 32-1, 3층 (대청동2가)"),
      open("블랑드래쉬", "부산광역시 수영구 광서로11번길 41"),
    ] });
    const o = { fetcher: f, deadline: deadline() };
    expect(await checkName("리브아헤어남천점", "services-beauty-hair", busan, undefined, o)).toMatchObject({ status: "similar", record: { name: "리브아 헤어 남천점" } });
    expect(await checkName("전포 베이진 헤어", "services-beauty-hair", busan, undefined, o)).toMatchObject({ status: "similar", record: { name: "베이진 헤어" } });
    expect(await checkName("인디크헤어 남포본점", "services-beauty-hair", busan, undefined, o)).toMatchObject({ status: "similar" });
    // 고유한 말이 다르면 그대로 '자료에 없음'
    expect((await checkName("블랑드헤어 광안수영역점", "services-beauty-hair", busan, undefined, o)).status).toBe("none");
    expect((await checkName("온천장 쉼헤어", "services-beauty-hair", busan, undefined, o)).status).toBe("none");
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
    expect(c).toMatchObject({ status: "elsewhere", where: "경기도 성남시 등 2곳" });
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
  it("지점 이름 없이 등록된 체인은 상호가 같고 주소에 지점 자리가 있을 때만 같은 곳", async () => {
    const busan = all.find((r) => r.slug === "busan") as Region;
    const f = fakeLicense({ beauty_salons: [
      open("준오 헤어", "부산광역시 부산진구 서면로 71, 2층 (부전동)"),
      open("살롱드하루 부산대점", "부산광역시 금정구 금정로 82-1"),
      open("블랑드래쉬", "부산광역시 수영구 광서로11번길 41"),
    ] });
    const o = { fetcher: f, deadline: deadline() };
    expect(await checkName("준오헤어 서면역점", "services-beauty-hair", busan, undefined, o)).toMatchObject({ status: "open", byArea: "서면" });
    expect(await checkName("살롱드하루 서면점", "services-beauty-hair", busan, undefined, o)).toMatchObject({ status: "similar", byArea: "" });
    // 앞 글자만 같은 다른 가게는 비슷하다고 하지 않는다
    expect((await checkName("블랑드헤어 광안수영역점", "services-beauty-hair", busan, undefined, o)).status).toBe("none");
  });
  it("폐업 기록이 있어도 같은 상호가 지점 자리에서 영업 중이면 영업 중", async () => {
    const busan = all.find((r) => r.slug === "busan") as Region;
    const f = fakeLicense({ beauty_salons: [
      closed("어썸헤어 서면점", "부산광역시 부산진구 서면로 10", "20240516"),
      open("어썸헤어", "부산광역시 부산진구 서면로 68"),
    ] });
    const c = await checkName("어썸헤어 서면점", "services-beauty-hair", busan, undefined, { fetcher: f, deadline: deadline() });
    expect(c).toMatchObject({ status: "open", byArea: "서면" });
  });
  it("지점 없이 상호만 댄 체인은 옛 폐업 기록이 있어도 같은 상호 매장이 영업 중이면 '폐업'이라 하지 않는다", async () => {
    const daejeon = { id: "dj", slug: "daejeon", level: "sido", parent_id: null, name_ko: "대전광역시", name_en: "Daejeon", aliases: ["대전"], leaves: [] } as unknown as Region;
    const f = fakeLicense({ bakeries: [
      closed("성심당", "대전광역시 중구 대종로480번길 15", "20150107"),
      open("성심당본점", "대전광역시 중구 대종로480번길 15, 1층"),
      open("성심당 롯데대전점6", "대전광역시 서구 계룡로 598"),
    ], rest_cafes: [
      closed("커피인터뷰", "대전광역시 유성구 반석로142번길 15-7", "20250203"),
      open("커피인터뷰 반석점", "대전광역시 유성구 반석로142번길 15-7"),
    ] });
    const o = { fetcher: f, deadline: deadline() };
    const a = await checkName("성심당", "places-cafes", daejeon, undefined, o);
    expect(a.status).toBe("similar");
    expect(a.sameName).toBe(2);
    expect((await checkName("커피인터뷰", "places-cafes", daejeon, undefined, o)).status).toBe("similar");
    // 옛 폐업 기록과 다른 곳에서 '베이커리카페'를 붙여 영업 중인 같은 상호
    const jeju = all.find((r) => r.slug === "jeju") as Region;
    const j = fakeLicense({
      rest_cafes: [closed("제주당", "제주특별자치도 서귀포시 막숙포로 74", "20220516")],
      general_restaurants: [open("제주당베이커리카페", "제주특별자치도 제주시 애월읍 신엄리 1")],
    });
    expect((await checkName("제주당", "places-cafes", jeju, undefined, { fetcher: j, deadline: deadline() })).status).toBe("similar");
    // 지점까지 댔으면 그 지점의 폐업 기록을 그대로 쓴다
    _resetLicenseCache();
    const g = fakeLicense({ rest_cafes: [closed("커피인터뷰 반석점", "대전광역시 유성구 반석로142번길 15-7", "20250203"), open("커피인터뷰 유성점", "대전광역시 유성구 온천로 102")] });
    expect((await checkName("커피인터뷰 반석점", "places-cafes", daejeon, undefined, { fetcher: g, deadline: deadline() })).status).toBe("closed");
  });
  it("병원 쪽 검색이 끊겼으면 의원 폐업 기록만 보고 폐업이라 하지 않는다", async () => {
    const f = fakeLicense({ clinics: [closed("가나치과의원", "전남광주통합특별시 북구 우치로 1", "20240301")] }, { fail: ["hospitals"] });
    const c = await checkName("가나치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline(), perTryMs: 200 });
    expect(c.status).toBe("unknown");
  });
  it("검색이 하나라도 끊겼으면 '이름 조금 다름'도 말하지 않는다", async () => {
    const busan = all.find((r) => r.slug === "busan") as Region;
    let n = 0;
    const base = fakeLicense({ beauty_salons: [open("르에보센텀점", "부산광역시 해운대구 센텀중앙로 60")] });
    // 두 번째 이후 검색(고유한 부분 '에보')이 끊긴 경우
    const f = (async (u: string | URL) => (n++ < 2 ? base(u) : Promise.reject(new Error("reset")))) as typeof fetch;
    const c = await checkName("르에보 서면점", "services-beauty-hair", busan, undefined, { fetcher: f, deadline: deadline(), perTryMs: 200 });
    expect(c.status).toBe("unknown");
  });
  it("하루 호출 한도에 걸리면 그 자료는 자정까지 다시 부르지 않고, 확인 못 함으로 둔다", async () => {
    const calls: string[] = [];
    const base = fakeLicense({ clinics: [open("완플란트치과의원", "전남광주통합특별시 서구 1")] }, { calls });
    const f = (async (u: string | URL) => {
      if (String(u).includes("/hospitals/")) {
        calls.push("hospitals:429");
        return new Response('{"OpenAPI_ServiceResponse":{"cmmMsgHeader":{"errMsg":"LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR"}}}', { status: 429 });
      }
      return base(u);
    }) as typeof fetch;
    const quota = new Map<string, number>();
    const c = await checkName("가나치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline(), quota });
    expect(c.status).toBe("unknown");
    expect(quota.get("병원")).toBe(nextKstMidnight());
    // 한도에 걸린 뒤로는 병원 자료를 다시 부르지 않는다 (첫 한 번만)
    expect(calls.filter((x) => x === "hospitals:429")).toHaveLength(1);
    // 의원 자료로 영업 중이 확인되는 곳은 그대로 영업 중
    expect((await checkName("완플란트치과의원", DENTAL, gwangju, undefined, { fetcher: f, deadline: deadline() })).status).toBe("open");
  });
  it("한국 시간 자정", () => {
    expect(new Date(nextKstMidnight(Date.parse("2026-12-21T06:30:00Z"))).toISOString()).toBe("2026-12-21T15:00:00.000Z");
    expect(new Date(nextKstMidnight(Date.parse("2026-12-21T15:00:00Z"))).toISOString()).toBe("2026-12-22T15:00:00.000Z");
  });
  it("'해지개 카페'는 다른 지역의 '해지개카페'보다 이 동네 '해지개'를 먼저 본다", async () => {
    const jeju = all.find((r) => r.slug === "jeju") as Region;
    const f = fakeLicense({ rest_cafes: [open("해지개카페", "경상남도 고성군 1"), open("해지개", "제주특별자치도 제주시 애월읍 애월북서길 52")] });
    const c = await checkName("해지개 카페", "places-cafes", jeju, undefined, { fetcher: f, deadline: deadline() });
    expect(c.status).toBe("similar");
    expect(c.record?.name).toBe("해지개");
  });
  it("카페·베이커리 질문은 제과점 인허가까지 찾는다 (빵집을 폐업이나 없음으로 세지 않게)", async () => {
    const jeju = all.find((r) => r.slug === "jeju") as Region;
    const calls: string[] = [];
    const f = fakeLicense({
      rest_cafes: [closed("새빌", "제주특별자치도 제주시 애월읍 평화로 1529", "20260701")],
      bakeries: [open("새빌", "제주특별자치도 제주시 애월읍 평화로 1529"), open("하하 베이커리", "제주특별자치도 서귀포시 1")],
    }, { calls });
    const o = { fetcher: f, deadline: deadline() };
    expect((await checkName("새빌", "places-cafes", jeju, undefined, o)).status).toBe("open");
    expect((await checkName("하하 베이커리", "places-cafes", jeju, undefined, o)).status).toBe("open");
    expect(calls.some((c) => c.startsWith("bakeries:"))).toBe(true);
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
    const base = { totals: { open: 3, closed: 0, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 0 }, checkedAt: "2026-12-21T00:00:00Z" } as FactCheck;
    expect(needsRun(undefined)).toBe(true);
    expect(needsRun(base, Date.parse("2026-12-22T00:00:00Z"))).toBe(false);
    const part = { ...base, totals: { ...base.totals, unknown: 2 } };
    expect(needsRun(part, Date.parse("2026-12-21T00:10:00Z"))).toBe(false);
    expect(needsRun(part, Date.parse("2026-12-21T00:16:00Z"))).toBe(true);
    // 하루 한도에 걸렸으면 풀리는 시각(한국 자정)까지 기다린다
    const capped = { ...part, limited: { services: ["병원"], until: "2026-12-21T15:00:00Z" } };
    expect(needsRun(capped, Date.parse("2026-12-21T10:00:00Z"))).toBe(false);
    expect(needsRun(capped, Date.parse("2026-12-21T15:01:00Z"))).toBe(true);
    // 이름 맞추기 규칙이 바뀌면 옛 판의 '자료에 없음' 줄이 있는 결과만 바로 다시 돈다
    const row = { id: "x", name: "리브아헤어남천점", models: [], status: "none" as const };
    expect(needsRun({ ...base, rows: [row] }, Date.parse("2026-12-21T00:01:00Z"))).toBe(true);
    expect(needsRun({ ...base, rows: [{ ...row, rule: NAME_RULE }] }, Date.parse("2026-12-21T00:01:00Z"))).toBe(false);
  });
});

describe("사실 확인 화면", () => {
  const latest = (): Results => weeks()[0];
  const fc = (): FactCheck => ({
    slug: "services-health-dental--gwangju", week: latest().week_start, checkedAt: "2026-12-21T03:30:00Z",
    rows: [
      { id: "a", name: "이한치과의원", models: [{ id: "anthropic/claude-haiku-5.5", rank: 2 }], status: "elsewhere", where: "경기도 성남시 등 3곳", record: { name: "이한치과의원", address: "경기도 성남시 분당구 1", status: "영업중", licensedOn: "", closedOn: "" } },
      { id: "b", name: "<b>가나</b>치과", models: [{ id: "openai/gpt-6-luna", rank: 1 }], status: "closed", record: { name: "가나치과", address: "전남광주통합특별시 북구 1", status: "폐업", licensedOn: "", closedOn: "20260604" } },
      { id: "c", name: "완플란트치과의원", models: [{ id: "google/gemini-3.5-flash-lite", rank: 5 }], status: "open", sameName: 1, record: { name: "완플란트치과의원", address: "전남광주통합특별시 서구 1", status: "영업중", licensedOn: "", closedOn: "" } },
    ],
    totals: { open: 1, closed: 1, elsewhere: 1, similar: 0, none: 0, other: 0, unknown: 0 },
    perModel: [{ model: "anthropic/claude-haiku-5.5", label: "Claude", named: 1, counts: { open: 0, closed: 0, elsewhere: 1, similar: 0, none: 0, other: 0, unknown: 0 } }],
    services: ["의원", "병원"],
  });
  it("맞지 않는 곳을 먼저, 가게 이름은 이스케이프하고 폐업일과 다른 지역을 적는다", async () => {
    const { factPage } = await import("../src/views/facts.js");
    const h = factPage({ slug: "services-health-dental--gwangju", place: "광주광역시", category: "치과", latest: latest(), fc: fc(), findHref: "/?region=gwangju" });
    expect(h).toContain("3곳 중 1곳 영업 중");
    expect(h).toContain("맞지 않는 곳 2곳");
    expect(h).toContain("2026.06.04 폐업");
    expect(h).toContain("경기도 성남시 등 3곳");
    expect(h).not.toContain("<b>가나</b>");
    expect(h).toContain("12/21 12:30 확인");
  });
  it("확인 못 한 곳이 남았으면 '맞지 않는 곳이 없다'고 단정하지 않는다", async () => {
    const { factPage } = await import("../src/views/facts.js");
    const f = fc();
    f.rows = [f.rows[2], { ...f.rows[0], status: "unknown", where: undefined, record: undefined }];
    f.totals = { open: 1, closed: 0, elsewhere: 0, similar: 0, none: 0, other: 0, unknown: 1 };
    const h = factPage({ slug: "s", place: "광주광역시", category: "치과", latest: latest(), fc: f, findHref: "/" });
    expect(h).not.toContain("이번 주엔 맞지 않는 곳이 없어요");
    expect(h).not.toContain("모두 이 지역에서 영업 중");
    expect(h).toContain("지금까지 확인한 1곳 중엔 맞지 않는 곳이 없어요");
  });
  it("아직 결과가 없으면 확인 중으로 보여 주고 이름은 그대로 보인다", async () => {
    const { factPage } = await import("../src/views/facts.js");
    const h = factPage({ slug: "s", place: "광주광역시", category: "치과", latest: latest(), findHref: "/" });
    expect(h).toContain("확인 중");
    expect(h).toContain("완플란트");
  });
  it("가게 화면 '대신 부른 곳' 옆에 폐업·다른 지역 표시와 확인 화면 링크", async () => {
    const { shopPage } = await import("../src/views/shop.js");
    const { buildLedger } = await import("../src/ledger.js");
    const { history, overview } = await import("./helpers.js");
    const ov = overview();
    const L = buildLedger({ results: weeks(), history: history(), overview: ov, entity: ov.entity, regionSlug: "gwangju", categoryKey: DENTAL });
    const row = L.rows.find((r) => r.instead.length);
    expect(row).toBeDefined();
    const name = row!.instead[0].name;
    const f = { ...fc(), week: L.latestWeek, rows: [{ ...fc().rows[0], name }] };
    const page = { mine: [], ledger: L, entity: ov.entity, regionName: "광주", categoryName: "치과", license: { state: "skipped" }, receipts: [], stale: false } as any;
    const h = shopPage(page, undefined, f);
    expect(h).toContain(`광주 인허가에 없는 이름`);
    expect(h).toContain(`href="/q/services-health-dental--gwangju"`);
    // 다른 주 결과는 붙이지 않는다
    expect(shopPage(page, undefined, { ...f, week: "2026-11-01" })).not.toContain("인허가 확인 보기");
  });
});
