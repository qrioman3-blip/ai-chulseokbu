import { describe, expect, it, beforeEach } from "vitest";
import { coreKeyword, mentionsShop, searchTerms } from "../src/names.js";
import { _resetLicenseCache, inRegion, lookupLicense, nameScore } from "../src/license.js";
import { classify } from "../src/sources.js";
import { regionIdsUnder, sameName } from "../src/service.js";
import { fx, regions } from "./helpers.js";

describe("가게 이름 맞추기", () => {
  it("인허가 검색어는 지역 낱말·지점·업종 꼬리를 뗀 부분", () => {
    expect(coreKeyword("광주 완플란트치과의원")).toBe("완플란트");
    expect(coreKeyword("르에보 서면점")).toBe("르에보");
    expect(coreKeyword("수완스타치과의원 광주")).toBe("수완스타");
    expect(searchTerms("르에보 서면점")).toContain("에보"); // 공식 이름 "르 에보(LE EVO) 서면점"
  });
  it("링크 제목에 이름이 앞뒤 바뀌어 있어도 같은 가게", () => {
    expect(mentionsShop("완플란트치과의원 광주", ["광주 완플란트치과의원"])).toBe(true);
    expect(mentionsShop("365굿플란트치과의원", ["광주 완플란트치과의원"])).toBe(false);
  });
});

describe("가게 찾기: 이름이 똑같을 때만 바로 넘긴다", () => {
  it("띄어쓰기, 지역 낱말, 괄호 속 한글 이름은 같은 이름", () => {
    expect(sameName("광주 완플란트치과의원", "완플란트치과의원")).toBe(true);
    expect(sameName("르에보 서면점", "LEEVO Hair Busan Seomyeon (르에보 서면점)")).toBe(true);
  });
  it("일부만 같으면 고르게 한다", () => {
    expect(sameName("완플란트", "완플란트치과의원")).toBe(false);
    expect(sameName("미소치과", "삼성연세고운미소치과")).toBe(false);
  });
  it("검색 결과는 이 지역과 그 아래 지역 가게만", () => {
    const rs = regions();
    const busan = rs.find((r) => r.slug === "busan")!;
    const ids = regionIdsUnder({ regions: rs } as never, busan.id);
    expect(ids.has(busan.id)).toBe(true);
    expect(ids.has(rs.find((r) => r.slug === "busan-seomyeon")!.id)).toBe(true);
    expect(ids.has(rs.find((r) => r.slug === "jeju")!.id)).toBe(false);
  });
});

describe("인허가 주소가 GenRank 지역 안인가", () => {
  const rs = regions();
  const gj = rs.find((r) => r.slug === "gwangju")!;
  it("광주: 통합특별시 주소는 광주 다섯 구만", () => {
    expect(inRegion("전남광주통합특별시 서구 상무중앙로34번길 2", gj)).toBe(true);
    expect(inRegion("전남광주통합특별시 목포시 백년대로 319", gj)).toBe(false);
    expect(inRegion("광주광역시 북구 용봉로 1", gj)).toBe(true);
  });
  it("시군구 지역은 부모 시도 + 구 이름", () => {
    const bs = rs.find((r) => r.slug === "busan")!;
    const sm = rs.find((r) => r.slug === "busan-seomyeon")!;
    expect(inRegion("부산광역시 부산진구 전포대로 196", sm, bs)).toBe(true);
    expect(inRegion("부산광역시 해운대구 센텀중앙로 60", sm, bs)).toBe(false);
  });
  it("지점 이름이 맞는 쪽이 더 가깝다", () => {
    expect(nameScore("르 에보(LE EVO) 서면점", ["르에보 서면점"])).toBeGreaterThan(nameScore("르에보센텀점", ["르에보 서면점"]));
  });
});

describe("인허가 조회 (공공데이터포털 응답 고정)", () => {
  beforeEach(() => {
    _resetLicenseCache();
    process.env.DATAGOKR_KEY = "test";
  });
  const fake = (map: Record<string, string>, failFirst = 0) => {
    let calls = 0;
    return (async (url: string | URL | Request) => {
      calls++;
      if (calls <= failFirst) throw new Error("ECONNRESET");
      const u = decodeURIComponent(String(url));
      const hit = Object.entries(map).find(([k]) => u.includes(k));
      const body = hit ? fx(hit[1]) : { response: { header: { resultCode: "0" }, body: { items: "", totalCount: 0 } } };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
  };
  const rs = regions();
  it("응답이 안 오면 정한 시간 안에 '확인 못 함'으로 끝난다", async () => {
    const hang = ((_u: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as typeof fetch;
    const t0 = Date.now();
    const r = await lookupLicense({ names: ["광주 완플란트치과의원"], categoryKey: "services-health-dental", region: rs.find((x) => x.slug === "gwangju")!,
      fetcher: hang, budgetMs: 1500 });
    expect(r.state).toBe("failed");
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it("완플란트: 영업 중, 서구 치평동", async () => {
    const r = await lookupLicense({ names: ["광주 완플란트치과의원"], categoryKey: "services-health-dental", region: rs.find((x) => x.slug === "gwangju")!,
      fetcher: fake({ "clinics/info": "license.clinics_완플란트.json" }) });
    expect(r.state).toBe("ok");
    if (r.state === "ok") {
      expect(r.best?.name).toBe("완플란트치과의원");
      expect(r.best?.open).toBe(true);
      expect(r.best?.roadAddress).toContain("서구 상무중앙로34번길 2");
    }
  });
  it("지금 응답이 없으면 마지막으로 확인한 결과를 날짜와 함께", async () => {
    const gj = rs.find((x) => x.slug === "gwangju")!;
    const ok = await lookupLicense({ names: ["광주 완플란트치과의원"], categoryKey: "services-health-dental", region: gj,
      fetcher: fake({ "clinics/info": "license.clinics_완플란트.json" }) });
    expect(ok.state === "ok" && ok.checkedAt).toBeTruthy();
    _resetLicenseCache(false); // 검색어 캐시만 비우고 마지막 결과는 남김
    const down = (async () => { throw new Error("ECONNRESET"); }) as typeof fetch;
    const r = await lookupLicense({ names: ["광주 완플란트치과의원"], categoryKey: "services-health-dental", region: gj, fetcher: down, budgetMs: 1200 });
    expect(r.state).toBe("ok");
    if (r.state === "ok") {
      expect(r.fromCopy).toBe(true);
      expect(r.best?.name).toBe("완플란트치과의원");
    }
  });
  it("예시 가게는 저장해 둔 결과도 없으면 12/18에 확인한 결과를 날짜와 함께", async () => {
    const down = (async () => { throw new Error("ECONNRESET"); }) as typeof fetch;
    const r = await lookupLicense({ names: ["윈드스톤"], categoryKey: "places-cafes", region: rs.find((x) => x.slug === "jeju")!,
      fetcher: down, budgetMs: 1200, entityId: "61ed3cd1-d4c7-4821-8281-92fa4c539c6c" });
    expect(r.state === "ok" && r.fromCopy && r.checkedAt?.slice(0, 10)).toBe("2026-12-18");
    expect(r.state === "ok" && r.best?.roadAddress).toContain("제주시 애월읍");
  });
  it("연결이 두 번 끊겨도 세 번째에 받는다", async () => {
    const r = await lookupLicense({ names: ["광주 완플란트치과의원"], categoryKey: "services-health-dental", region: rs.find((x) => x.slug === "gwangju")!,
      fetcher: fake({ "clinics/info": "license.clinics_완플란트.json" }, 2) });
    expect(r.state === "ok" && r.best?.name).toBe("완플란트치과의원");
  });
  it("르에보 서면점: '르에보'로 못 찾으면 '에보'로 찾아 공식 이름 '르 에보(LE EVO) 서면점'", async () => {
    const r = await lookupLicense({ names: ["르에보 서면점"], categoryKey: "services-beauty-hair", region: rs.find((x) => x.slug === "busan")!,
      fetcher: fake({ "LIKE]=르에보": "license.beauty_르에보.json", "LIKE]=에보": "license.beauty_에보_부산진구.json" }) });
    expect(r.state === "ok" && r.best?.name).toBe("르 에보(LE EVO) 서면점");
  });
  it("GenRank 실제 이름 'LEEVO Hair Busan Seomyeon (르에보 서면점)'으로도 괄호 속 한글로 찾는다", async () => {
    const name = "LEEVO Hair Busan Seomyeon (르에보 서면점)";
    expect(searchTerms(name).slice(0, 2)).toEqual(["르에보", "에보"]);
    const r = await lookupLicense({ names: [name], categoryKey: "services-beauty-hair", region: rs.find((x) => x.slug === "busan")!,
      fetcher: fake({ "LIKE]=르에보": "license.beauty_르에보.json", "LIKE]=에보": "license.beauty_에보_부산진구.json" }) });
    expect(r.state === "ok" && r.best?.name).toBe("르 에보(LE EVO) 서면점");
  });
  it("윈드스톤: 카페는 휴게음식점(서울 폐업)이 아니라 일반음식점(제주 애월)", async () => {
    const r = await lookupLicense({ names: ["윈드스톤"], categoryKey: "places-cafes", region: rs.find((x) => x.slug === "jeju")!,
      fetcher: fake({ "rest_cafes/info": "license.restcafes_윈드스톤.json", "general_restaurants/info": "license.restaurants_윈드스톤.json" }) });
    expect(r.state === "ok" && r.best?.roadAddress).toContain("제주시 애월읍");
  });
  it("미르치과: 광주 안 폐업 기록을 따로 알려 준다", async () => {
    const r = await lookupLicense({ names: ["첨단미르치과병원"], categoryKey: "services-health-dental", region: rs.find((x) => x.slug === "gwangju")!,
      fetcher: fake({ "hospitals/info": "license.hospitals_미르치과_광주.json" }) });
    expect(r.state).toBe("ok");
    if (r.state === "ok") {
      expect(r.best?.name).toBe("첨단미르치과병원");
      expect(r.closedSameName.some((c) => c.closedOn === "2018-09-17")).toBe(true);
    }
  });
  it("키가 없으면 건너뛴다 (화면은 그대로)", async () => {
    delete process.env.DATAGOKR_KEY;
    const r = await lookupLicense({ names: ["윈드스톤"], categoryKey: "places-cafes", region: rs[0] });
    expect(r.state).toBe("skipped");
  });
});

describe("출처 종류", () => {
  it("도메인 → 출석부 종류", () => {
    expect(classify("m.place.naver.com", "directory").label).toBe("네이버 플레이스");
    expect(classify("blog.naver.com", "portal").label).toBe("블로그 글");
    expect(classify("dentstat.com", "other").kind).toBe("dental-compare");
    expect(classify("www.hira.or.kr", "public").kind).toBe("public");
    expect(classify("unknown.example", "media").label).toBe("언론");
  });
});

describe("할 일 문장의 업종 말", () => {
  it("치과는 진료 과목, 미용실은 시술 메뉴, 카페는 메뉴", async () => {
    const { actionText, OUR_SITE } = await import("../src/sources.js");
    expect(actionText(OUR_SITE.action, "services-health-dental")).toBe("홈페이지에 동 이름, 업종 이름(치과), 영업시간, 진료 과목까지 글로 적기");
    expect(actionText(OUR_SITE.action, "services-beauty-hair")).toContain("업종 이름(미용실)");
    expect(actionText(OUR_SITE.action, "services-beauty-hair")).toContain("시술 메뉴와 가격");
    expect(actionText(OUR_SITE.action, "places-cafes")).toBe("홈페이지에 동 이름, 업종 이름(카페), 영업시간, 메뉴까지 글로 적기");
  });
});

describe("찾기 입력", () => {
  it("업종 이름만 넣으면 가게 이름을 다시 받음", async () => {
    const { isGenericName } = await import("../src/names.js");
    for (const n of ["치과", "광주 치과", "광주치과 추천", "카페", "제주 카페", "미용실", "서면 헤어"]) expect(isGenericName(n)).toBe(true);
    for (const n of ["완플란트", "완플란트치과", "르에보", "윈드스톤", "미르치과", "365굿플란트치과의원"]) expect(isGenericName(n)).toBe(false);
  });
  it("받침에 맞는 와/과", async () => {
    const { wa } = await import("../src/html.js");
    expect(wa("완플란트")).toBe("와");
    expect(wa("미르치과병원")).toBe("과");
    expect(wa("LEEVO")).toBe("와");
  });
});
